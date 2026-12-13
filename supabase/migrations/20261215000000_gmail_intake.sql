-- Gmail intake: connected mailboxes, a job queue with retries, and storing processed mail.
--
-- Rules kept here:
--   * Only the server (service role) writes mail, sub-items, mailboxes and jobs.
--   * Staff can never read a mailbox's stored Google token, not even encrypted.
--   * Each Gmail message is stored at most once per agency.
--   * Failed jobs are kept (never deleted) and shown to the agency as "Could not process".

-- 1. Where each email came from in Gmail -----------------------------------------------------
ALTER TABLE public.mailroom_items
  ADD COLUMN gmail_message_id text CHECK (gmail_message_id IS NULL OR char_length(gmail_message_id) <= 64),
  ADD COLUMN gmail_thread_id text CHECK (gmail_thread_id IS NULL OR char_length(gmail_thread_id) <= 64),
  ADD COLUMN received_at timestamptz;
CREATE UNIQUE INDEX mailroom_items_gmail_message_unique
  ON public.mailroom_items (agency_id, gmail_message_id) WHERE gmail_message_id IS NOT NULL;

-- 2. Connected mailboxes (one per agency) -----------------------------------------------------
CREATE TABLE public.agency_mailboxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL UNIQUE REFERENCES public.agencies(id) ON DELETE RESTRICT,
  email_address text NOT NULL CHECK (email_address = lower(email_address) AND char_length(email_address) <= 320),
  -- AES-GCM encrypted by the server; the key is never in the database.
  refresh_token_ciphertext text,
  last_history_id text,
  watch_expires_at timestamptz,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'needs_reconnect', 'disconnected')),
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  connected_by uuid REFERENCES auth.users(id),
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'connected' OR refresh_token_ciphertext IS NOT NULL)
);
-- The same Gmail address cannot feed two agencies.
CREATE UNIQUE INDEX agency_mailboxes_active_email_unique
  ON public.agency_mailboxes (email_address) WHERE status <> 'disconnected';
ALTER TABLE public.agency_mailboxes ENABLE ROW LEVEL SECURITY;
-- Column-level grant: the token column is not readable by signed-in users at all.
GRANT SELECT (id, agency_id, email_address, watch_expires_at, status, last_error, connected_at, updated_at)
  ON public.agency_mailboxes TO authenticated;
GRANT ALL ON TABLE public.agency_mailboxes TO service_role;
CREATE POLICY "Agency members can view their mailbox status"
ON public.agency_mailboxes FOR SELECT TO authenticated
USING (public.is_agency_member(agency_id));
CREATE TRIGGER agency_mailboxes_keep_agency BEFORE UPDATE ON public.agency_mailboxes
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();

-- 3. Job queue -------------------------------------------------------------------------------
CREATE TABLE public.intake_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('history', 'message')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Stops the same notice or message from being queued twice.
  dedupe_key text NOT NULL UNIQUE CHECK (char_length(dedupe_key) <= 200),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  -- Short technical reason. Never contains email text.
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'processing') = (locked_at IS NOT NULL))
);
CREATE INDEX intake_jobs_ready_idx ON public.intake_jobs (run_after, id) WHERE status = 'pending';
CREATE INDEX intake_jobs_agency_status_idx ON public.intake_jobs (agency_id, status);
ALTER TABLE public.intake_jobs ENABLE ROW LEVEL SECURITY;
-- No direct access for signed-in users: they use intake_health / intake_failures below.
GRANT ALL ON TABLE public.intake_jobs TO service_role;
CREATE TRIGGER intake_jobs_keep_agency BEFORE UPDATE ON public.intake_jobs
  FOR EACH ROW EXECUTE FUNCTION public.keep_agency_fixed();

-- 4. Queue functions (server only) -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_intake_job(_agency_id uuid, _kind text, _payload jsonb, _dedupe_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.intake_jobs (agency_id, kind, payload, dedupe_key)
  VALUES (_agency_id, _kind, coalesce(_payload, '{}'::jsonb), _dedupe_key)
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN FOUND;
END;
$$;

-- Hands out ready jobs. Safe when several workers run at once (SKIP LOCKED). Jobs stuck in
-- "processing" for 10 minutes (a crashed worker) are put back, or failed if out of attempts.
CREATE OR REPLACE FUNCTION public.claim_intake_jobs(_limit integer)
RETURNS SETOF public.intake_jobs
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  UPDATE public.intake_jobs
  SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
      locked_at = NULL,
      last_error = 'The worker stopped before finishing',
      updated_at = now()
  WHERE status = 'processing' AND locked_at < now() - interval '10 minutes';

  RETURN QUERY
  UPDATE public.intake_jobs AS j
  SET status = 'processing', attempts = j.attempts + 1, locked_at = now(), updated_at = now()
  WHERE j.id IN (
    SELECT ready.id FROM public.intake_jobs AS ready
    WHERE ready.status = 'pending' AND ready.run_after <= now()
    ORDER BY ready.run_after, ready.id
    LIMIT greatest(1, least(_limit, 50))
    FOR UPDATE SKIP LOCKED
  )
  RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_intake_job(_job_id bigint, _note text)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.intake_jobs
  SET status = 'done', locked_at = NULL, note = left(_note, 200), last_error = NULL, updated_at = now()
  WHERE id = _job_id AND status = 'processing';
$$;

-- Retries with a growing wait (1, 4, 16 minutes...), then gives up and keeps the job as failed.
-- _give_up skips the retries for errors that need a person (e.g. the mailbox was disconnected).
CREATE OR REPLACE FUNCTION public.fail_intake_job(_job_id bigint, _error text, _give_up boolean DEFAULT false)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.intake_jobs
  SET status = CASE WHEN _give_up OR attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
      run_after = now() + (power(4, greatest(attempts - 1, 0)) * interval '1 minute'),
      locked_at = NULL,
      last_error = left(_error, 300),
      updated_at = now()
  WHERE id = _job_id AND status = 'processing'
  RETURNING status;
$$;

-- Gives a job back without counting it as an attempt (the run ran out of time before starting it).
CREATE OR REPLACE FUNCTION public.release_intake_job(_job_id bigint)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.intake_jobs
  SET status = 'pending', attempts = greatest(attempts - 1, 0), locked_at = NULL, updated_at = now()
  WHERE id = _job_id AND status = 'processing';
$$;

-- Stores one processed email with its topics and student match, all or nothing.
-- Returns the mail item id; if the email was stored before, returns the existing id unchanged.
CREATE OR REPLACE FUNCTION public.store_processed_mail(_mail jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  _agency_id uuid := (_mail->>'agency_id')::uuid;
  _item_id uuid;
  _student_id uuid := nullif(_mail->>'student_id', '')::uuid;
  _sub jsonb;
BEGIN
  IF coalesce(_mail->>'gmail_message_id', '') = '' THEN
    RAISE EXCEPTION 'A Gmail message id is required.';
  END IF;

  INSERT INTO public.mailroom_items (
    agency_id, counselor_email, subject, folder_key, fault_detail, status,
    gmail_message_id, gmail_thread_id, received_at,
    student_id, match_status, match_reason, match_suggestion_ids
  ) VALUES (
    _agency_id,
    left(_mail->>'from_address', 320),
    left(coalesce(nullif(_mail->>'subject', ''), '(no subject)'), 300),
    _mail->>'folder_key',
    left(nullif(_mail->>'fault_detail', ''), 500),
    'received',
    _mail->>'gmail_message_id',
    _mail->>'gmail_thread_id',
    (_mail->>'received_at')::timestamptz,
    _student_id,
    (CASE WHEN _student_id IS NULL THEN 'unsure' ELSE 'matched' END)::public.mail_match_status,
    left(_mail->>'match_reason', 300),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_mail->'match_suggestion_ids', '[]'::jsonb))::uuid), '{}')
  )
  ON CONFLICT (agency_id, gmail_message_id) WHERE gmail_message_id IS NOT NULL DO NOTHING
  RETURNING id INTO _item_id;

  IF _item_id IS NULL THEN
    SELECT id INTO _item_id FROM public.mailroom_items
    WHERE agency_id = _agency_id AND gmail_message_id = _mail->>'gmail_message_id';
    RETURN _item_id;
  END IF;

  FOR _sub IN SELECT * FROM jsonb_array_elements(coalesce(_mail->'sub_items', '[]'::jsonb)) LOOP
    INSERT INTO public.mail_sub_items (
      agency_id, mailroom_item_id, position, topic, summary, concern_level, concern_reason, evidence_checked
    ) VALUES (
      _agency_id, _item_id, (_sub->>'position')::smallint, (_sub->>'topic')::public.sub_item_topic,
      left(_sub->>'summary', 240), (_sub->>'concern_level')::public.concern_level,
      left(nullif(_sub->>'concern_reason', ''), 400), (_sub->>'evidence_checked')::boolean
    );
  END LOOP;

  RETURN _item_id;
END;
$$;

-- Suggestions must point at students of the same agency.
CREATE OR REPLACE FUNCTION public.check_mail_suggestions_agency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM unnest(NEW.match_suggestion_ids) AS s(id)
    WHERE NOT EXISTS (SELECT 1 FROM public.students st WHERE st.id = s.id AND st.agency_id = NEW.agency_id)
  ) THEN
    RAISE EXCEPTION 'Suggested students must belong to the same agency as the email.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mailroom_items_suggestions_agency BEFORE INSERT OR UPDATE OF match_suggestion_ids ON public.mailroom_items
  FOR EACH ROW EXECUTE FUNCTION public.check_mail_suggestions_agency();

REVOKE ALL ON FUNCTION public.enqueue_intake_job(uuid, text, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_intake_jobs(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_intake_job(bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_intake_job(bigint, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_intake_job(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.store_processed_mail(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_intake_job(uuid, text, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_intake_jobs(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_intake_job(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_intake_job(bigint, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_intake_job(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.store_processed_mail(jsonb) TO service_role;

-- 5. What agency staff can see and do ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.intake_health(_agency_id uuid)
RETURNS TABLE (waiting bigint, working bigint, could_not_process bigint, processed_last_day bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    count(*) FILTER (WHERE status = 'pending'),
    count(*) FILTER (WHERE status = 'processing'),
    count(*) FILTER (WHERE status = 'failed'),
    count(*) FILTER (WHERE status = 'done' AND updated_at > now() - interval '1 day')
  FROM public.intake_jobs
  WHERE agency_id = _agency_id
    AND (public.is_agency_member(_agency_id) OR public.is_platform_admin());
$$;

CREATE OR REPLACE FUNCTION public.intake_failures(_agency_id uuid)
RETURNS TABLE (job_id bigint, kind text, gmail_message_id text, attempts integer, last_error text, failed_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT j.id, j.kind, j.payload->>'messageId', j.attempts, j.last_error, j.updated_at
  FROM public.intake_jobs j
  WHERE j.agency_id = _agency_id AND j.status = 'failed'
    AND (public.is_agency_member(_agency_id) OR public.is_platform_admin())
  ORDER BY j.updated_at DESC
  LIMIT 50;
$$;

-- A team member can try a failed email again. Logged.
CREATE OR REPLACE FUNCTION public.retry_intake_job(_job_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _agency_id uuid;
BEGIN
  SELECT agency_id INTO _agency_id FROM public.intake_jobs WHERE id = _job_id AND status = 'failed';
  IF _agency_id IS NULL OR NOT public.is_agency_member(_agency_id) THEN
    RAISE EXCEPTION 'Failed job not found.';
  END IF;
  UPDATE public.intake_jobs
  SET status = 'pending', attempts = 0, run_after = now(), updated_at = now()
  WHERE id = _job_id;
  INSERT INTO public.activity_log (agency_id, user_id, action, subject_type, subject_id, details)
  VALUES (_agency_id, auth.uid(), 'retried_intake', 'agency', _agency_id, jsonb_build_object('job_id', _job_id));
END;
$$;

-- An agency admin can disconnect the mailbox. The stored token is wiped; the record is kept.
CREATE OR REPLACE FUNCTION public.disconnect_agency_mailbox(_agency_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.agency_members
    WHERE agency_id = _agency_id AND user_id = auth.uid() AND role = 'agency_admin'
  ) THEN
    RAISE EXCEPTION 'Only an agency admin can disconnect the mailbox.';
  END IF;
  UPDATE public.agency_mailboxes
  SET status = 'disconnected', refresh_token_ciphertext = NULL, watch_expires_at = NULL, updated_at = now()
  WHERE agency_id = _agency_id;
  INSERT INTO public.activity_log (agency_id, user_id, action, subject_type, subject_id)
  VALUES (_agency_id, auth.uid(), 'disconnected_mailbox', 'agency', _agency_id);
END;
$$;

REVOKE ALL ON FUNCTION public.intake_health(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.intake_failures(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.retry_intake_job(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.disconnect_agency_mailbox(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.intake_health(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.intake_failures(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retry_intake_job(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.disconnect_agency_mailbox(uuid) TO authenticated;

ALTER PUBLICATION supabase_realtime ADD TABLE public.agency_mailboxes;
