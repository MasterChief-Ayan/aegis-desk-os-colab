-- Tests for email sub-items (topics). Run with scripts/test-db.sh.
\set ON_ERROR_STOP on
\o /dev/null

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-4000-8000-0000000000a1', 'counselor@agency-a.example'),
  ('10000000-0000-4000-8000-0000000000b1', 'counselor@agency-b.example');
INSERT INTO public.agencies (id, name, authorized_domain) VALUES
  ('20000000-0000-4000-8000-00000000000a', 'Agency A', 'agency-a.example'),
  ('20000000-0000-4000-8000-00000000000b', 'Agency B', 'agency-b.example');
INSERT INTO public.agency_members (agency_id, user_id) VALUES
  ('20000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-0000000000a1'),
  ('20000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-0000000000b1');
INSERT INTO public.mailroom_items (id, agency_id, counselor_email, subject) VALUES
  ('30000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-00000000000a', 'x@a.example', 'IELTS and bank statement');
-- Written by the server when mail arrives
INSERT INTO public.mail_sub_items (id, agency_id, mailroom_item_id, position, topic, summary, concern_level, concern_reason, evidence_checked) VALUES
  ('50000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-00000000000a', '30000000-0000-4000-8000-0000000000a1', 1, 'english_test', 'IELTS result sent', 'high', 'Test date is more than two years ago', true),
  ('50000000-0000-4000-8000-0000000000a2', '20000000-0000-4000-8000-00000000000a', '30000000-0000-4000-8000-0000000000a1', 2, 'bank_statement', 'Bank statement sent', 'none', NULL, true);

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
GRANT USAGE ON SCHEMA t TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;

SELECT t.fails($$INSERT INTO public.mail_sub_items (agency_id, mailroom_item_id, position, topic, summary, evidence_checked)
                 VALUES ('20000000-0000-4000-8000-00000000000b', '30000000-0000-4000-8000-0000000000a1', 3, 'fees', 'x', true)$$,
  'a sub-item can never be attached to another agency''s email');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a1', false);
SELECT t.check((SELECT count(*) FROM public.mail_sub_items) = 2, 'Agency A sees both topics of its email');
SELECT t.fails($$INSERT INTO public.mail_sub_items (agency_id, mailroom_item_id, position, topic, summary, evidence_checked)
                 VALUES ('20000000-0000-4000-8000-00000000000a', '30000000-0000-4000-8000-0000000000a1', 3, 'fees', 'x', true)$$,
  'counselors cannot add topics by hand');
SELECT t.fails($$UPDATE public.mail_sub_items SET concern_level = 'none' WHERE id = '50000000-0000-4000-8000-0000000000a1'$$,
  'counselors cannot quietly lower a concern level');
SELECT t.fails($$DELETE FROM public.mail_sub_items WHERE id = '50000000-0000-4000-8000-0000000000a1'$$,
  'counselors cannot delete a topic');
SELECT t.fails($$SELECT public.approve_sub_item('50000000-0000-4000-8000-0000000000a1', 'ok')$$,
  'approving a topic needs the responsibility confirmation');

SELECT public.approve_sub_item('50000000-0000-4000-8000-0000000000a2', 'I reviewed this item and accept responsibility for recording this decision.');
SELECT t.check((SELECT status = 'approved' AND approved_by = '10000000-0000-4000-8000-0000000000a1'
                FROM public.mail_sub_items WHERE id = '50000000-0000-4000-8000-0000000000a2'),
  'a counselor can approve one topic on its own');
SELECT t.check((SELECT status FROM public.mail_sub_items WHERE id = '50000000-0000-4000-8000-0000000000a1') = 'needs_review',
  'approving one topic leaves the other topics waiting for review');
SELECT t.check(EXISTS (SELECT 1 FROM public.audit_actions WHERE action = 'approved_sub_item:bank_statement'),
  'each topic approval is written to the audit log');
SELECT t.fails($$SELECT public.approve_sub_item('50000000-0000-4000-8000-0000000000a2', 'I reviewed this item and accept responsibility for recording this decision.')$$,
  'a topic cannot be approved twice');

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000b1', false);
SELECT t.check((SELECT count(*) FROM public.mail_sub_items) = 0, 'Agency B sees none of Agency A''s topics');
SELECT t.fails($$SELECT public.approve_sub_item('50000000-0000-4000-8000-0000000000a1', 'I reviewed this item and accept responsibility for recording this decision.')$$,
  'Agency B cannot approve Agency A''s topic');
RESET ROLE;

\o
\echo 'ALL SUB-ITEM CHECKS PASSED'
