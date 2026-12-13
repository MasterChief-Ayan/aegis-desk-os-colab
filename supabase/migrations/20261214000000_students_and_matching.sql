-- Student IDs and email matching (AEGIS spec: Student IDs and Email Matching).
--
-- * Every student gets a code such as STU-0042, numbered separately for each agency, created
--   by the database (two emails arriving at once can never get the same number), and never
--   changed or reused.
-- * A student can have several linked email addresses (their own, a parent's ...). The
--   student's OWN address can belong to only one student; a parent's address may be linked
--   to siblings, in which case matching answers "unsure" and a person decides.
-- * Mail items record which student they belong to, or that they are unsure and why.
-- * Assigning, linking and merging are done only through the logged functions below.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
CREATE TYPE public.identifier_type AS ENUM ('email', 'passport', 'application_number');
CREATE TYPE public.identifier_relationship AS ENUM ('self', 'parent', 'guardian', 'sibling', 'other');
CREATE TYPE public.mail_match_status AS ENUM ('matched', 'unsure', 'not_student');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE public.agency_student_counters (
  agency_id uuid PRIMARY KEY REFERENCES public.agencies(id) ON DELETE CASCADE,
  last_value integer NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);
ALTER TABLE public.agency_student_counters ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.agency_student_counters TO service_role;
-- No policies and no grants for signed-in users: only the functions below use it.

CREATE TABLE public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  student_code text NOT NULL CHECK (student_code ~ '^STU-[0-9]{4,}$'),
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'merged')),
  merged_into uuid REFERENCES public.students(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  UNIQUE (agency_id, student_code),
  CHECK ((status = 'merged') = (merged_into IS NOT NULL)),
  CHECK (merged_into IS DISTINCT FROM id)
);
CREATE INDEX students_agency_idx ON public.students (agency_id, status);
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.students TO authenticated;
GRANT ALL ON TABLE public.students TO service_role;

CREATE POLICY "Agency members can view their students"
ON public.students FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));

-- A code and agency never change, even after a merge.
CREATE OR REPLACE FUNCTION public.keep_student_code_fixed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.student_code IS DISTINCT FROM OLD.student_code OR NEW.agency_id IS DISTINCT FROM OLD.agency_id THEN
    RAISE EXCEPTION 'A student code and agency can never be changed.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER students_keep_code BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.keep_student_code_fixed();

CREATE TABLE public.student_identifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  type public.identifier_type NOT NULL,
  -- Emails: lowercase address. Passport and application numbers (later): a keyed hash only.
  value text NOT NULL CHECK (char_length(value) BETWEEN 3 AND 320),
  -- What staff see for hashed values, e.g. "****5821".
  display_hint text,
  relationship public.identifier_relationship NOT NULL DEFAULT 'self',
  added_by uuid REFERENCES auth.users(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, type, value),
  CHECK (type <> 'email' OR value = lower(btrim(value)))
);
-- A student's own address, passport or application number belongs to one student only.
CREATE UNIQUE INDEX student_identifiers_self_unique
  ON public.student_identifiers (agency_id, type, value) WHERE relationship = 'self';
CREATE INDEX student_identifiers_lookup ON public.student_identifiers (agency_id, type, value);
ALTER TABLE public.student_identifiers ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.student_identifiers TO authenticated;
GRANT ALL ON TABLE public.student_identifiers TO service_role;

CREATE POLICY "Agency members can view their students' linked details"
ON public.student_identifiers FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));

-- Log for student actions (create, link, merge). Mail actions stay in audit_actions.
CREATE TABLE public.activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_log_agency_idx ON public.activity_log (agency_id, created_at DESC);
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.activity_log TO authenticated;
GRANT ALL ON TABLE public.activity_log TO service_role;

CREATE POLICY "Agency members can view their activity log"
ON public.activity_log FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));

-- ---------------------------------------------------------------------------
-- Mail items: which student, or why unsure
-- ---------------------------------------------------------------------------
ALTER TABLE public.mailroom_items
  ADD COLUMN student_id uuid REFERENCES public.students(id) ON DELETE RESTRICT,
  ADD COLUMN match_status public.mail_match_status NOT NULL DEFAULT 'unsure',
  ADD COLUMN match_reason text CHECK (match_reason IS NULL OR char_length(match_reason) <= 300),
  ADD COLUMN match_suggestion_ids uuid[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT mailroom_items_match_consistent CHECK ((match_status = 'matched') = (student_id IS NOT NULL));
CREATE INDEX mailroom_items_student_idx ON public.mailroom_items (student_id);
CREATE INDEX mailroom_items_unmatched_idx ON public.mailroom_items (agency_id, created_at DESC)
  WHERE match_status = 'unsure' AND archived_at IS NULL;

-- A mail item and its student must belong to the same agency.
CREATE OR REPLACE FUNCTION public.check_mail_student_agency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.student_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.students s WHERE s.id = NEW.student_id AND s.agency_id = NEW.agency_id
  ) THEN
    RAISE EXCEPTION 'A mail item can only belong to a student of the same agency.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mailroom_items_student_agency BEFORE INSERT OR UPDATE OF student_id ON public.mailroom_items
  FOR EACH ROW EXECUTE FUNCTION public.check_mail_student_agency();

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Next STU code for an agency. One row lock per agency makes it safe when many emails arrive at once.
CREATE OR REPLACE FUNCTION public.next_student_code(_agency_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_value integer;
BEGIN
  INSERT INTO public.agency_student_counters AS c (agency_id, last_value)
  VALUES (_agency_id, 1)
  ON CONFLICT (agency_id) DO UPDATE SET last_value = c.last_value + 1
  RETURNING c.last_value INTO next_value;
  RETURN 'STU-' || CASE WHEN next_value < 10000 THEN lpad(next_value::text, 4, '0') ELSE next_value::text END;
END;
$$;
REVOKE ALL ON FUNCTION public.next_student_code(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_student_code(uuid) TO service_role;

-- Internal: adds an identifier, refusing a student's own detail that already belongs to someone else.
CREATE OR REPLACE FUNCTION public.add_student_identifier_internal(
  _student_id uuid,
  _type public.identifier_type,
  _value text,
  _relationship public.identifier_relationship,
  _actor uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  student_agency uuid;
  normalized text;
  existing_code text;
BEGIN
  IF _type <> 'email' THEN
    RAISE EXCEPTION 'Only email addresses can be linked for now.';
  END IF;
  normalized := lower(btrim(_value));
  IF normalized !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'That does not look like an email address.';
  END IF;

  SELECT agency_id INTO student_agency FROM public.students WHERE id = _student_id AND status = 'active';
  IF student_agency IS NULL THEN
    RAISE EXCEPTION 'Student not found.';
  END IF;

  IF _relationship = 'self' THEN
    SELECT s.student_code INTO existing_code
    FROM public.student_identifiers i JOIN public.students s ON s.id = i.student_id
    WHERE i.agency_id = student_agency AND i.type = _type AND i.value = normalized
      AND i.relationship = 'self' AND i.student_id <> _student_id
    LIMIT 1;
    IF existing_code IS NOT NULL THEN
      RAISE EXCEPTION 'This address already belongs to %.', existing_code;
    END IF;
  END IF;

  INSERT INTO public.student_identifiers (agency_id, student_id, type, value, relationship, added_by)
  VALUES (student_agency, _student_id, _type, normalized, _relationship, _actor)
  ON CONFLICT (student_id, type, value) DO UPDATE SET relationship = EXCLUDED.relationship;

  INSERT INTO public.activity_log (agency_id, user_id, action, subject_type, subject_id, details)
  VALUES (student_agency, _actor, 'linked_identifier', 'student', _student_id,
          jsonb_build_object('type', _type, 'relationship', _relationship));
END;
$$;
REVOKE ALL ON FUNCTION public.add_student_identifier_internal(uuid, public.identifier_type, text, public.identifier_relationship, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_student_identifier_internal(uuid, public.identifier_type, text, public.identifier_relationship, uuid)
  TO service_role;

-- Counselor creates a student. The code is generated, never typed.
CREATE OR REPLACE FUNCTION public.create_student(_agency_id uuid, _display_name text)
RETURNS SETOF public.students
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
BEGIN
  IF NOT public.is_agency_member(_agency_id) THEN
    RAISE EXCEPTION 'Agency access is required.';
  END IF;
  IF _display_name IS NULL OR char_length(btrim(_display_name)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Enter the student''s name (up to 120 characters).';
  END IF;

  INSERT INTO public.students (agency_id, student_code, display_name, created_by)
  VALUES (_agency_id, public.next_student_code(_agency_id), btrim(_display_name), auth.uid())
  RETURNING id INTO new_id;

  INSERT INTO public.activity_log (agency_id, user_id, action, subject_type, subject_id)
  VALUES (_agency_id, auth.uid(), 'created_student', 'student', new_id);

  RETURN QUERY SELECT * FROM public.students WHERE id = new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_student(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_student(uuid, text) TO authenticated, service_role;

-- Counselor links an address to a student, e.g. a parent's email.
CREATE OR REPLACE FUNCTION public.link_student_identifier(
  _student_id uuid,
  _type public.identifier_type,
  _value text,
  _relationship public.identifier_relationship
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  student_agency uuid;
BEGIN
  SELECT agency_id INTO student_agency FROM public.students WHERE id = _student_id;
  IF student_agency IS NULL OR NOT public.is_agency_member(student_agency) THEN
    RAISE EXCEPTION 'Student not found.';
  END IF;
  PERFORM public.add_student_identifier_internal(_student_id, _type, _value, _relationship, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.link_student_identifier(uuid, public.identifier_type, text, public.identifier_relationship) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_student_identifier(uuid, public.identifier_type, text, public.identifier_relationship)
  TO authenticated, service_role;

-- Counselor files an unsure email under a student, optionally linking the sender for next time.
CREATE OR REPLACE FUNCTION public.assign_mail_to_student(
  _item_id uuid,
  _student_id uuid,
  _link_sender boolean,
  _relationship public.identifier_relationship
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item record;
  target record;
BEGIN
  SELECT id, agency_id, counselor_email INTO item FROM public.mailroom_items WHERE id = _item_id FOR UPDATE;
  IF item.id IS NULL OR NOT public.is_agency_member(item.agency_id) THEN
    RAISE EXCEPTION 'Mail item not found.';
  END IF;
  SELECT id, agency_id, student_code, status INTO target FROM public.students WHERE id = _student_id;
  IF target.id IS NULL OR target.agency_id <> item.agency_id OR target.status <> 'active' THEN
    RAISE EXCEPTION 'Student not found.';
  END IF;

  UPDATE public.mailroom_items
  SET student_id = _student_id, match_status = 'matched', match_reason = 'Assigned by a counselor',
      match_suggestion_ids = '{}'
  WHERE id = _item_id;

  IF _link_sender THEN
    PERFORM public.add_student_identifier_internal(_student_id, 'email', item.counselor_email, _relationship, auth.uid());
  END IF;

  INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation, agency_id)
  VALUES (_item_id, auth.uid(), 'assigned', target.student_code, item.agency_id);
END;
$$;
REVOKE ALL ON FUNCTION public.assign_mail_to_student(uuid, uuid, boolean, public.identifier_relationship) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_mail_to_student(uuid, uuid, boolean, public.identifier_relationship)
  TO authenticated, service_role;

-- Counselor marks an email as not about any student (e.g. a university newsletter).
CREATE OR REPLACE FUNCTION public.mark_mail_not_student(_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item_agency uuid;
BEGIN
  SELECT agency_id INTO item_agency FROM public.mailroom_items WHERE id = _item_id FOR UPDATE;
  IF item_agency IS NULL OR NOT public.is_agency_member(item_agency) THEN
    RAISE EXCEPTION 'Mail item not found.';
  END IF;
  UPDATE public.mailroom_items
  SET student_id = NULL, match_status = 'not_student', match_reason = 'Marked as not a student email',
      match_suggestion_ids = '{}'
  WHERE id = _item_id;
  INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation, agency_id)
  VALUES (_item_id, auth.uid(), 'not_student', 'Marked as not a student email', item_agency);
END;
$$;
REVOKE ALL ON FUNCTION public.mark_mail_not_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_mail_not_student(uuid) TO authenticated, service_role;

-- Counselor merges two records of the same person. Never automatic, and needs a typed confirmation:
--   MERGE STU-0009 INTO STU-0007
CREATE OR REPLACE FUNCTION public.merge_students(_keep_id uuid, _remove_id uuid, _confirmation text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  keep_row record;
  remove_row record;
BEGIN
  SELECT id, agency_id, student_code, status INTO keep_row FROM public.students WHERE id = _keep_id FOR UPDATE;
  SELECT id, agency_id, student_code, status INTO remove_row FROM public.students WHERE id = _remove_id FOR UPDATE;
  IF keep_row.id IS NULL OR remove_row.id IS NULL OR keep_row.agency_id <> remove_row.agency_id
     OR NOT public.is_agency_member(keep_row.agency_id) THEN
    RAISE EXCEPTION 'Students not found.';
  END IF;
  IF keep_row.id = remove_row.id OR keep_row.status <> 'active' OR remove_row.status <> 'active' THEN
    RAISE EXCEPTION 'Choose two different active students.';
  END IF;
  IF _confirmation IS DISTINCT FROM format('MERGE %s INTO %s', remove_row.student_code, keep_row.student_code) THEN
    RAISE EXCEPTION 'Type the confirmation exactly: MERGE % INTO %', remove_row.student_code, keep_row.student_code;
  END IF;

  -- Move linked details; drop exact duplicates the kept student already has.
  DELETE FROM public.student_identifiers r
  WHERE r.student_id = _remove_id AND EXISTS (
    SELECT 1 FROM public.student_identifiers k
    WHERE k.student_id = _keep_id AND k.type = r.type AND k.value = r.value
  );
  UPDATE public.student_identifiers SET student_id = _keep_id WHERE student_id = _remove_id;

  UPDATE public.mailroom_items SET student_id = _keep_id WHERE student_id = _remove_id;

  -- The removed code stays as an alias pointing to the kept student, so old links never break.
  UPDATE public.students SET status = 'merged', merged_into = _keep_id WHERE id = _remove_id;

  INSERT INTO public.activity_log (agency_id, user_id, action, subject_type, subject_id, details)
  VALUES (keep_row.agency_id, auth.uid(), 'merged_student', 'student', _keep_id,
          jsonb_build_object('removed', remove_row.student_code, 'kept', keep_row.student_code));
END;
$$;
REVOKE ALL ON FUNCTION public.merge_students(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_students(uuid, uuid, text) TO authenticated, service_role;

-- Live updates for the student list.
ALTER PUBLICATION supabase_realtime ADD TABLE public.students;
