-- Production hardening
--
-- Fixes, in plain words:
--   1. Sign-up no longer makes anyone "staff". Nobody sees agency data until the founder
--      adds them to an agency.
--   2. Every record belongs to one agency, and the database only shows a user the
--      records of the agencies they are a member of.
--   3. Mail items can no longer be deleted. They can be archived, and that is logged.
--   4. (Demo rows were moved out of the migrations into supabase/seed.sql.)
--   6. The founder admin is no longer tied to one hard-coded email address.
--
-- This migration expects an empty database (a fresh Supabase project). It stops with a
-- clear error if it finds existing rows that have no agency.

-- ---------------------------------------------------------------------------
-- 0. Safety check: refuse to run on a database that already holds data
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mailroom_items)
     OR EXISTS (SELECT 1 FROM public.custom_folders)
     OR EXISTS (SELECT 1 FROM public.support_messages)
     OR EXISTS (SELECT 1 FROM public.audit_actions)
     OR EXISTS (SELECT 1 FROM public.ledger_transactions) THEN
    RAISE EXCEPTION 'production_hardening expects empty tables. Assign existing rows to an agency first.';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. Remove automatic roles and the hard-coded founder email
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS assign_initial_role_after_signup ON auth.users;
DROP FUNCTION IF EXISTS public.assign_initial_role();

-- The 'staff' role is no longer used: access to agency data comes from agency membership.
DELETE FROM public.user_roles WHERE role = 'staff';

-- ---------------------------------------------------------------------------
-- 2. Agencies and membership
-- ---------------------------------------------------------------------------
CREATE TABLE public.agencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  authorized_domain text NOT NULL UNIQUE CHECK (authorized_domain = lower(authorized_domain)),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agencies TO authenticated;
GRANT ALL ON TABLE public.agencies TO service_role;

CREATE TYPE public.agency_member_role AS ENUM ('agency_admin', 'counselor');

CREATE TABLE public.agency_members (
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.agency_member_role NOT NULL DEFAULT 'counselor',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agency_id, user_id)
);
CREATE INDEX agency_members_user_id_idx ON public.agency_members (user_id);
ALTER TABLE public.agency_members ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.agency_members TO authenticated;
GRANT ALL ON TABLE public.agency_members TO service_role;

-- Helper checks. SECURITY DEFINER so policies can call them without recursive RLS;
-- each one only ever answers about the signed-in caller (auth.uid()).
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_roles r
    WHERE r.user_id = auth.uid() AND r.role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_member(_agency_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.agency_members m
    WHERE m.agency_id = _agency_id AND m.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_agency_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_agency_member(uuid) TO authenticated, service_role;

CREATE POLICY "Members and the founder can view their agencies"
ON public.agencies FOR SELECT TO authenticated
USING (public.is_agency_member(id) OR public.is_platform_admin());

CREATE POLICY "Only the founder can add agencies"
ON public.agencies FOR INSERT TO authenticated
WITH CHECK (public.is_platform_admin());

CREATE POLICY "Only the founder can update agencies"
ON public.agencies FOR UPDATE TO authenticated
USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY "Users see their own memberships; the founder sees all"
ON public.agency_members FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- 3. Tie every record to an agency
-- ---------------------------------------------------------------------------
ALTER TABLE public.mailroom_items
  ADD COLUMN agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN archived_by uuid REFERENCES auth.users(id);
CREATE INDEX mailroom_items_agency_created_idx ON public.mailroom_items (agency_id, created_at DESC);

ALTER TABLE public.custom_folders
  ADD COLUMN agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE;
CREATE INDEX custom_folders_agency_idx ON public.custom_folders (agency_id);

ALTER TABLE public.support_messages
  ADD COLUMN agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE;
CREATE INDEX support_messages_agency_idx ON public.support_messages (agency_id);

ALTER TABLE public.audit_actions
  ADD COLUMN agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  ADD CONSTRAINT audit_actions_mailroom_item_fk
    FOREIGN KEY (mailroom_item_id) REFERENCES public.mailroom_items(id) ON DELETE RESTRICT;
CREATE INDEX audit_actions_agency_idx ON public.audit_actions (agency_id);

ALTER TABLE public.ledger_transactions
  ADD COLUMN agency_id uuid NOT NULL UNIQUE REFERENCES public.agencies(id) ON DELETE RESTRICT;

-- A record can never be moved to another agency.
CREATE OR REPLACE FUNCTION public.keep_agency_fixed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.agency_id IS DISTINCT FROM OLD.agency_id THEN
    RAISE EXCEPTION 'A record cannot be moved to another agency.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mailroom_items_keep_agency BEFORE UPDATE ON public.mailroom_items
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();
CREATE TRIGGER custom_folders_keep_agency BEFORE UPDATE ON public.custom_folders
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();
CREATE TRIGGER support_messages_keep_agency BEFORE UPDATE ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();
CREATE TRIGGER ledger_transactions_keep_agency BEFORE UPDATE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();

-- ---------------------------------------------------------------------------
-- 4. Mail items: agency-only access, no deleting, changes only through logged actions
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Staff and admins can view mailroom items" ON public.mailroom_items;
DROP POLICY IF EXISTS "Staff and admins can add mailroom items" ON public.mailroom_items;
DROP POLICY IF EXISTS "Staff and admins can update mailroom items" ON public.mailroom_items;
DROP POLICY IF EXISTS "Staff and admins can delete mailroom items" ON public.mailroom_items;

-- Signed-in users may only read. New mail arrives through the server (service role);
-- approving and archiving go through the logged functions below.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.mailroom_items FROM authenticated;

CREATE POLICY "Agency members can view their agency's mail items"
ON public.mailroom_items FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));

-- ---------------------------------------------------------------------------
-- 5. Audit log: agency-only, written only by the logged functions
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Staff and admins can view audit actions" ON public.audit_actions;
DROP POLICY IF EXISTS "Users can create their own audit actions" ON public.audit_actions;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.audit_actions FROM authenticated;

CREATE POLICY "Agency members can view their agency's audit log"
ON public.audit_actions FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));

-- ---------------------------------------------------------------------------
-- 6. Custom folders: agency-only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Staff and admins can view custom folders" ON public.custom_folders;
DROP POLICY IF EXISTS "Users can create custom folders" ON public.custom_folders;
DROP POLICY IF EXISTS "Creators can update custom folders" ON public.custom_folders;
DROP POLICY IF EXISTS "Creators can delete custom folders" ON public.custom_folders;

CREATE POLICY "Agency members and the founder can view folders"
ON public.custom_folders FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id) OR public.is_platform_admin());

CREATE POLICY "Agency members can create folders in their agency"
ON public.custom_folders FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() AND public.is_agency_member(agency_id));

CREATE POLICY "Creators can update their folders"
ON public.custom_folders FOR UPDATE TO authenticated
USING (created_by = auth.uid() AND public.is_agency_member(agency_id))
WITH CHECK (created_by = auth.uid() AND public.is_agency_member(agency_id));

CREATE POLICY "Creators can delete their folders"
ON public.custom_folders FOR DELETE TO authenticated
USING (created_by = auth.uid() AND public.is_agency_member(agency_id));

-- ---------------------------------------------------------------------------
-- 7. Support messages: sent from an agency the user belongs to
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authors and admins can read support messages" ON public.support_messages;
DROP POLICY IF EXISTS "Users can send support messages" ON public.support_messages;
DROP POLICY IF EXISTS "Authors and admins can update support messages" ON public.support_messages;
DROP POLICY IF EXISTS "Authors and admins can delete support messages" ON public.support_messages;
REVOKE UPDATE, DELETE ON TABLE public.support_messages FROM authenticated;

CREATE POLICY "Authors and the founder can read support messages"
ON public.support_messages FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY "Agency members can send support messages"
ON public.support_messages FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid() AND public.is_agency_member(agency_id));

-- ---------------------------------------------------------------------------
-- 8. Logged actions
-- ---------------------------------------------------------------------------
-- Same name and arguments as before, so the app keeps working. Now SECURITY DEFINER with
-- explicit agency checks, because signed-in users can no longer update mail items directly.
CREATE OR REPLACE FUNCTION public.approve_mailroom_item(_item_id uuid, _user_id uuid, _confirmation text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item_agency uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> _user_id THEN
    RAISE EXCEPTION 'Authenticated user mismatch';
  END IF;
  IF _confirmation <> 'I reviewed this item and accept responsibility for recording this decision.' THEN
    RAISE EXCEPTION 'Required responsibility confirmation missing';
  END IF;

  SELECT agency_id INTO item_agency FROM public.mailroom_items WHERE id = _item_id FOR UPDATE;
  IF item_agency IS NULL OR NOT public.is_agency_member(item_agency) THEN
    RAISE EXCEPTION 'Mailroom item not found or already approved';
  END IF;

  UPDATE public.mailroom_items
  SET status = 'approved', approved_by = _user_id, approved_at = now()
  WHERE id = _item_id AND status <> 'approved' AND archived_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mailroom item not found or already approved';
  END IF;

  INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation, agency_id)
  VALUES (_item_id, _user_id, 'approved', _confirmation, item_agency);
END;
$$;
REVOKE ALL ON FUNCTION public.approve_mailroom_item(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_mailroom_item(uuid, uuid, text) TO authenticated, service_role;

-- Archiving replaces deleting: the item stays, hidden from the active list, and the action is logged.
CREATE OR REPLACE FUNCTION public.archive_mailroom_item(_item_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item_agency uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 3 OR char_length(_reason) > 300 THEN
    RAISE EXCEPTION 'A short reason (3 to 300 characters) is required to archive an item.';
  END IF;

  SELECT agency_id INTO item_agency FROM public.mailroom_items WHERE id = _item_id FOR UPDATE;
  IF item_agency IS NULL OR NOT public.is_agency_member(item_agency) THEN
    RAISE EXCEPTION 'Mailroom item not found or already archived';
  END IF;

  UPDATE public.mailroom_items
  SET archived_at = now(), archived_by = auth.uid()
  WHERE id = _item_id AND archived_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mailroom item not found or already archived';
  END IF;

  INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation, agency_id)
  VALUES (_item_id, auth.uid(), 'archived', trim(_reason), item_agency);
END;
$$;
REVOKE ALL ON FUNCTION public.archive_mailroom_item(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_mailroom_item(uuid, text) TO authenticated, service_role;

-- Founder adds an already-invited person to an agency (invite them first from
-- Supabase > Authentication > Users > Invite user).
CREATE OR REPLACE FUNCTION public.add_agency_member(_agency_id uuid, _email text, _role public.agency_member_role)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  member_id uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Founder access is required.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agencies WHERE id = _agency_id) THEN
    RAISE EXCEPTION 'Agency record was not found.';
  END IF;

  SELECT id INTO member_id FROM auth.users WHERE lower(email) = lower(trim(_email));
  IF member_id IS NULL THEN
    RAISE EXCEPTION 'No account exists for this email yet. Invite the person first.';
  END IF;

  INSERT INTO public.agency_members (agency_id, user_id, role)
  VALUES (_agency_id, member_id, _role)
  ON CONFLICT (agency_id, user_id) DO UPDATE SET role = EXCLUDED.role;
END;
$$;
REVOKE ALL ON FUNCTION public.add_agency_member(uuid, text, public.agency_member_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_agency_member(uuid, text, public.agency_member_role) TO authenticated, service_role;

-- Founder creates an agency and its ledger row together, so they can never get out of step.
CREATE OR REPLACE FUNCTION public.create_agency_record(
  _agency_name text,
  _authorized_domain text,
  _milestone_1_status text,
  _milestone_2_status text,
  _net_lifetime_value text
)
RETURNS SETOF public.ledger_transactions
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  new_agency_id uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administrator access is required.';
  END IF;
  IF _milestone_1_status NOT IN ('PENDING', 'PAID') OR _milestone_2_status NOT IN ('PENDING', 'PAID') THEN
    RAISE EXCEPTION 'Milestone status must be PENDING or PAID.';
  END IF;

  INSERT INTO public.agencies (name, authorized_domain)
  VALUES (trim(_agency_name), lower(trim(_authorized_domain)))
  RETURNING id INTO new_agency_id;

  RETURN QUERY
  INSERT INTO public.ledger_transactions (
    agency_id, agency_name, authorized_domain,
    milestone_1_status, milestone_1_paid_at, milestone_2_status, net_lifetime_value,
    intake_enabled, intake_started_at
  )
  VALUES (
    new_agency_id, trim(_agency_name), lower(trim(_authorized_domain)),
    _milestone_1_status, CASE WHEN _milestone_1_status = 'PAID' THEN now() END,
    _milestone_2_status, _net_lifetime_value,
    false, NULL
  )
  RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.create_agency_record(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agency_record(text, text, text, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Founder setup reminder
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.user_roles IS
  'Platform roles. Make the founder an admin once, in the SQL editor: '
  'INSERT INTO public.user_roles (user_id, role) SELECT id, ''admin'' FROM auth.users WHERE email = ''<founder email>'';';
