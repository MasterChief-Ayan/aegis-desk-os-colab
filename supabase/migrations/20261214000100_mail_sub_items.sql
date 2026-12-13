-- Sub-items: one email split into topics, each reviewed and approved on its own.
-- Only a short summary and a concern level are kept, never the email text or documents.
-- Sub-items are written by the server (service role) when mail arrives; staff can only read
-- them and approve them through the logged function below.

CREATE TYPE public.sub_item_topic AS ENUM (
  'english_test', 'bank_statement', 'passport', 'offer_letter', 'visa', 'housing', 'fees', 'other'
);
CREATE TYPE public.concern_level AS ENUM ('none', 'low', 'medium', 'high');

CREATE TABLE public.mail_sub_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  mailroom_item_id uuid NOT NULL REFERENCES public.mailroom_items(id) ON DELETE RESTRICT,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 12),
  topic public.sub_item_topic NOT NULL,
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 240),
  concern_level public.concern_level NOT NULL DEFAULT 'none',
  concern_reason text CHECK (concern_reason IS NULL OR char_length(concern_reason) <= 400),
  -- False when the AI quoted words that are not in the email: a person must read the original.
  evidence_checked boolean NOT NULL,
  status text NOT NULL DEFAULT 'needs_review' CHECK (status IN ('needs_review', 'approved')),
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mailroom_item_id, position),
  CHECK ((status = 'approved') = (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX mail_sub_items_item_idx ON public.mail_sub_items (mailroom_item_id);
CREATE INDEX mail_sub_items_agency_review_idx ON public.mail_sub_items (agency_id, status);
ALTER TABLE public.mail_sub_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.mail_sub_items TO authenticated;
GRANT ALL ON TABLE public.mail_sub_items TO service_role;

CREATE POLICY "Agency members can view their sub-items"
ON public.mail_sub_items FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));

CREATE TRIGGER mail_sub_items_keep_agency BEFORE UPDATE ON public.mail_sub_items
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();

-- A sub-item always belongs to the same agency as its email.
CREATE OR REPLACE FUNCTION public.check_sub_item_agency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.mailroom_items m WHERE m.id = NEW.mailroom_item_id AND m.agency_id = NEW.agency_id
  ) THEN
    RAISE EXCEPTION 'A sub-item must belong to the same agency as its email.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mail_sub_items_agency_check BEFORE INSERT ON public.mail_sub_items
  FOR EACH ROW EXECUTE FUNCTION public.check_sub_item_agency();

-- Counselor approves one topic of an email. Logged in the audit log.
CREATE OR REPLACE FUNCTION public.approve_sub_item(_sub_item_id uuid, _confirmation text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sub record;
BEGIN
  IF _confirmation <> 'I reviewed this item and accept responsibility for recording this decision.' THEN
    RAISE EXCEPTION 'Required responsibility confirmation missing';
  END IF;
  SELECT id, agency_id, mailroom_item_id, topic, status INTO sub
  FROM public.mail_sub_items WHERE id = _sub_item_id FOR UPDATE;
  IF sub.id IS NULL OR NOT public.is_agency_member(sub.agency_id) THEN
    RAISE EXCEPTION 'Sub-item not found or already approved';
  END IF;
  IF sub.status = 'approved' THEN
    RAISE EXCEPTION 'Sub-item not found or already approved';
  END IF;

  UPDATE public.mail_sub_items
  SET status = 'approved', approved_by = auth.uid(), approved_at = now()
  WHERE id = _sub_item_id;

  INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation, agency_id)
  VALUES (sub.mailroom_item_id, auth.uid(), 'approved_sub_item:' || sub.topic::text, _confirmation, sub.agency_id);
END;
$$;
REVOKE ALL ON FUNCTION public.approve_sub_item(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_sub_item(uuid, text) TO authenticated, service_role;

ALTER PUBLICATION supabase_realtime ADD TABLE public.mail_sub_items;
