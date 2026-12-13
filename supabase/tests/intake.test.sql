-- Tests for Gmail intake: mailboxes, the job queue and storing processed mail.
\set ON_ERROR_STOP on
\o /dev/null

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-4000-8000-0000000000a1', 'admin@agency-a.example'),
  ('10000000-0000-4000-8000-0000000000a2', 'counselor@agency-a.example'),
  ('10000000-0000-4000-8000-0000000000b1', 'counselor@agency-b.example');
INSERT INTO public.agencies (id, name, authorized_domain) VALUES
  ('20000000-0000-4000-8000-00000000000a', 'Agency A', 'agency-a.example'),
  ('20000000-0000-4000-8000-00000000000b', 'Agency B', 'agency-b.example');
INSERT INTO public.agency_members (agency_id, user_id, role) VALUES
  ('20000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-0000000000a1', 'agency_admin'),
  ('20000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-0000000000a2', 'counselor'),
  ('20000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-0000000000b1', 'counselor');
SELECT public.create_student('20000000-0000-4000-8000-00000000000a', 'Priya Sharma')
  FROM (SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a1', false)) AS s;
SELECT public.create_student('20000000-0000-4000-8000-00000000000b', 'Rahul Verma')
  FROM (SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000b1', false)) AS s;
INSERT INTO public.agency_mailboxes (agency_id, email_address, refresh_token_ciphertext) VALUES
  ('20000000-0000-4000-8000-00000000000a', 'inbox@agency-a.example', 'v1.secret.secret');

CREATE SCHEMA IF NOT EXISTS t;
CREATE OR REPLACE FUNCTION t.check(ok boolean, what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF;
  RAISE NOTICE 'ok  - %', what;
END $$;
CREATE OR REPLACE FUNCTION t.fails(statement text, what text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE failed boolean := false;
BEGIN
  BEGIN EXECUTE statement; EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAILED: % (it was allowed)', what; END IF;
  RAISE NOTICE 'ok  - %', what;
END $$;
CREATE OR REPLACE FUNCTION t.student(_agency uuid) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.students WHERE agency_id = _agency LIMIT 1
$$;
GRANT USAGE ON SCHEMA t TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated, service_role;

-- Server (service role) ----------------------------------------------------------------------
SET ROLE service_role;
SELECT t.check(public.enqueue_intake_job('20000000-0000-4000-8000-00000000000a', 'message', '{"messageId":"m1"}', 'a:m1'),
  'the server can queue a job');
SELECT t.check(NOT public.enqueue_intake_job('20000000-0000-4000-8000-00000000000a', 'message', '{"messageId":"m1"}', 'a:m1'),
  'the same email is never queued twice');
SELECT public.enqueue_intake_job('20000000-0000-4000-8000-00000000000a', 'message', '{"messageId":"m2"}', 'a:m2');
SELECT t.check((SELECT count(*) FROM public.claim_intake_jobs(10)) = 2, 'claiming hands out the ready jobs');
SELECT t.check((SELECT count(*) FROM public.claim_intake_jobs(10)) = 0, 'a claimed job is not handed out twice');

SELECT t.check(public.fail_intake_job((SELECT id FROM public.intake_jobs WHERE dedupe_key = 'a:m1'), 'Google returned HTTP 503.') = 'pending',
  'a failed job is retried');
SELECT t.check((SELECT run_after > now() FROM public.intake_jobs WHERE dedupe_key = 'a:m1'), 'a retry waits before running again');
UPDATE public.intake_jobs SET run_after = now() WHERE dedupe_key = 'a:m1';
SELECT public.claim_intake_jobs(10);
SELECT public.fail_intake_job((SELECT id FROM public.intake_jobs WHERE dedupe_key = 'a:m1'), 'again');
UPDATE public.intake_jobs SET run_after = now() WHERE dedupe_key = 'a:m1';
SELECT public.claim_intake_jobs(10);
SELECT t.check(public.fail_intake_job((SELECT id FROM public.intake_jobs WHERE dedupe_key = 'a:m1'), 'third time') = 'failed',
  'after 3 attempts the job stops and is kept as failed');

SELECT public.enqueue_intake_job('20000000-0000-4000-8000-00000000000a', 'message', '{"messageId":"m9"}', 'a:m9');
SELECT t.check(public.fail_intake_job((SELECT id FROM public.claim_intake_jobs(1)), 'Mailbox access was removed', true) = 'failed',
  'an error that needs a person stops retrying at once');
UPDATE public.intake_jobs SET status = 'done', locked_at = NULL WHERE dedupe_key = 'a:m9';

-- A crashed worker: the job is put back after 10 minutes
UPDATE public.intake_jobs SET locked_at = now() - interval '11 minutes' WHERE dedupe_key = 'a:m2';
SELECT t.check((SELECT count(*) FROM public.claim_intake_jobs(10)) = 1, 'a job left by a crashed worker is picked up again');
SELECT public.release_intake_job((SELECT id FROM public.intake_jobs WHERE dedupe_key = 'a:m2'));
SELECT t.check((SELECT status = 'pending' AND attempts = 1 FROM public.intake_jobs WHERE dedupe_key = 'a:m2'),
  'a job given back unstarted does not use up an attempt');

SELECT public.store_processed_mail(jsonb_build_object(
  'agency_id', '20000000-0000-4000-8000-00000000000a', 'gmail_message_id', 'm2', 'gmail_thread_id', 't2',
  'received_at', now(), 'from_address', 'priya@example.com', 'subject', 'IELTS and fees',
  'folder_key', 'flagged', 'fault_detail', 'Test date looks old',
  'student_id', t.student('20000000-0000-4000-8000-00000000000a'), 'match_reason', 'Matched by sender',
  'sub_items', jsonb_build_array(
    jsonb_build_object('position', 1, 'topic', 'english_test', 'summary', 'IELTS result', 'concern_level', 'high',
                       'concern_reason', 'Test date looks old', 'evidence_checked', true),
    jsonb_build_object('position', 2, 'topic', 'fees', 'summary', 'Asks about fees', 'concern_level', 'none',
                       'concern_reason', null, 'evidence_checked', true))));
SELECT t.check((SELECT count(*) FROM public.mail_sub_items) = 2, 'storing an email also stores its topics');
SELECT t.check((SELECT match_status = 'matched' FROM public.mailroom_items WHERE gmail_message_id = 'm2'),
  'a stored email keeps its student match');
SELECT public.store_processed_mail(jsonb_build_object(
  'agency_id', '20000000-0000-4000-8000-00000000000a', 'gmail_message_id', 'm2', 'gmail_thread_id', 't2',
  'received_at', now(), 'from_address', 'priya@example.com', 'subject', 'IELTS and fees', 'folder_key', 'flagged',
  'sub_items', jsonb_build_array(jsonb_build_object('position', 1, 'topic', 'fees', 'summary', 'x',
    'concern_level', 'none', 'evidence_checked', true))));
SELECT t.check((SELECT count(*) FROM public.mailroom_items WHERE gmail_message_id = 'm2') = 1
               AND (SELECT count(*) FROM public.mail_sub_items) = 2,
  'processing the same email twice stores it once');
SELECT t.fails($$SELECT public.store_processed_mail(jsonb_build_object(
  'agency_id', '20000000-0000-4000-8000-00000000000a', 'gmail_message_id', 'm3', 'received_at', now(),
  'from_address', 'x@example.com', 'subject', 's', 'folder_key', 'review',
  'student_id', t.student('20000000-0000-4000-8000-00000000000b')))$$,
  'an email can never be matched to another agency''s student');
SELECT t.fails($$SELECT public.store_processed_mail(jsonb_build_object(
  'agency_id', '20000000-0000-4000-8000-00000000000a', 'gmail_message_id', 'm4', 'received_at', now(),
  'from_address', 'x@example.com', 'subject', 's', 'folder_key', 'review',
  'match_suggestion_ids', jsonb_build_array(t.student('20000000-0000-4000-8000-00000000000b'))))$$,
  'suggestions can never point at another agency''s student');
SELECT t.check((SELECT count(*) FROM public.mailroom_items WHERE gmail_message_id IN ('m3', 'm4')) = 0,
  'a rejected email leaves nothing half-stored');
SELECT t.fails($$INSERT INTO public.agency_mailboxes (agency_id, email_address, refresh_token_ciphertext)
                 VALUES ('20000000-0000-4000-8000-00000000000b', 'inbox@agency-a.example', 'v1.x.y')$$,
  'one Gmail address cannot feed two agencies');
RESET ROLE;

-- Signed-in staff ----------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a2', false);
SELECT t.check((SELECT status FROM public.agency_mailboxes) = 'connected', 'staff can see their mailbox status');
SELECT t.fails($$SELECT refresh_token_ciphertext FROM public.agency_mailboxes$$,
  'staff can never read the stored Google token');
SELECT t.fails($$SELECT * FROM public.intake_jobs$$, 'staff cannot read the job queue directly');
SELECT t.fails($$SELECT public.claim_intake_jobs(10)$$, 'staff cannot run queue functions');
SELECT t.fails($$SELECT public.store_processed_mail('{"agency_id":"20000000-0000-4000-8000-00000000000a","gmail_message_id":"z"}')$$,
  'staff cannot store mail through the intake function');
SELECT t.check((SELECT could_not_process FROM public.intake_health('20000000-0000-4000-8000-00000000000a')) = 1,
  'staff see how many emails could not be processed');
SELECT t.check((SELECT last_error FROM public.intake_failures('20000000-0000-4000-8000-00000000000a')) = 'third time',
  'staff see why an email could not be processed');
SELECT public.retry_intake_job((SELECT job_id FROM public.intake_failures('20000000-0000-4000-8000-00000000000a')));
SELECT t.check((SELECT could_not_process FROM public.intake_health('20000000-0000-4000-8000-00000000000a')) = 0,
  'staff can send a failed email back for another try');
SELECT t.fails($$SELECT public.disconnect_agency_mailbox('20000000-0000-4000-8000-00000000000a')$$,
  'a counselor cannot disconnect the mailbox');

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000b1', false);
SELECT t.check((SELECT count(*) FROM public.agency_mailboxes) = 0, 'Agency B cannot see Agency A''s mailbox');
SELECT t.check((SELECT waiting + working + could_not_process + processed_last_day
                FROM public.intake_health('20000000-0000-4000-8000-00000000000a')) = 0,
  'Agency B learns nothing about Agency A''s intake');
SELECT t.check((SELECT count(*) FROM public.intake_failures('20000000-0000-4000-8000-00000000000a')) = 0,
  'Agency B cannot list Agency A''s failures');

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a1', false);
SELECT public.disconnect_agency_mailbox('20000000-0000-4000-8000-00000000000a');
RESET ROLE;
SELECT t.check((SELECT status = 'disconnected' AND refresh_token_ciphertext IS NULL FROM public.agency_mailboxes),
  'disconnecting wipes the stored token but keeps the record');
SELECT t.check(EXISTS (SELECT 1 FROM public.activity_log WHERE action = 'disconnected_mailbox'),
  'disconnecting is logged');

\o
\echo 'ALL INTAKE CHECKS PASSED'
