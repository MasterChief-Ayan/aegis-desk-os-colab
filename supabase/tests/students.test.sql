-- Security and behaviour tests for student IDs and matching. Run with scripts/test-db.sh.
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
INSERT INTO public.mailroom_items (id, agency_id, counselor_email, subject, match_reason) VALUES
  ('30000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-00000000000a', 'dad.new@example.com', 'Fee receipt', 'Unsure: the sender is not linked to any student'),
  ('30000000-0000-4000-8000-0000000000a2', '20000000-0000-4000-8000-00000000000a', 'newsletter@uni.example', 'Open day', 'Unsure: the sender is not linked to any student');

CREATE SCHEMA IF NOT EXISTS t;
CREATE OR REPLACE FUNCTION t.check(ok boolean, what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF;
  RAISE NOTICE 'ok  - %', what;
END $$;
CREATE OR REPLACE FUNCTION t.fails(statement text, what text, expected_message text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE message text;
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN others THEN
    message := SQLERRM;
  END;
  IF message IS NULL THEN RAISE EXCEPTION 'FAILED: % (it was allowed)', what; END IF;
  IF expected_message IS NOT NULL AND position(expected_message IN message) = 0 THEN
    RAISE EXCEPTION 'FAILED: % (wrong error: %)', what, message;
  END IF;
  RAISE NOTICE 'ok  - %', what;
END $$;
GRANT USAGE ON SCHEMA t TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;

-- ---------------------------------------------------------------- Agency A counselor
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a1', false);

SELECT t.check((SELECT student_code FROM public.create_student('20000000-0000-4000-8000-00000000000a', 'Priya Sharma')) = 'STU-0001',
  'the first student of an agency gets STU-0001');
SELECT t.check((SELECT student_code FROM public.create_student('20000000-0000-4000-8000-00000000000a', 'Priya Sharma')) = 'STU-0002',
  'a second student with the same name gets a different code (STU-0002)');
SELECT t.fails($$SELECT public.create_student('20000000-0000-4000-8000-00000000000b', 'Sneaky')$$,
  'a counselor cannot create students in another agency');
SELECT t.fails($$SELECT public.next_student_code('20000000-0000-4000-8000-00000000000a')$$,
  'counselors cannot take student numbers directly');
SELECT t.fails($$INSERT INTO public.students (agency_id, student_code, display_name) VALUES ('20000000-0000-4000-8000-00000000000a', 'STU-0099', 'Typed by hand')$$,
  'student codes cannot be typed by hand');
SELECT t.fails($$UPDATE public.students SET student_code = 'STU-0005' WHERE student_code = 'STU-0001'$$,
  'student codes cannot be changed');

SELECT public.link_student_identifier((SELECT id FROM public.students WHERE student_code = 'STU-0001'), 'email', ' Priya.One@Example.com ', 'self');
SELECT t.check(EXISTS (SELECT 1 FROM public.student_identifiers WHERE value = 'priya.one@example.com'),
  'linked addresses are stored trimmed and in lowercase');
SELECT t.fails($$SELECT public.link_student_identifier((SELECT id FROM public.students WHERE student_code = 'STU-0002'), 'email', 'priya.one@example.com', 'self')$$,
  'a student''s own address cannot also belong to another student, and the error names who has it', 'STU-0001');

SELECT public.link_student_identifier((SELECT id FROM public.students WHERE student_code = 'STU-0001'), 'email', 'shared.parent@example.com', 'parent');
SELECT public.link_student_identifier((SELECT id FROM public.students WHERE student_code = 'STU-0002'), 'email', 'shared.parent@example.com', 'parent');
SELECT t.check((SELECT count(*) FROM public.student_identifiers WHERE value = 'shared.parent@example.com') = 2,
  'a parent''s address can be linked to two siblings (matching then asks a person)');
SELECT t.fails($$SELECT public.link_student_identifier((SELECT id FROM public.students WHERE student_code = 'STU-0001'), 'passport', 'X1234567', 'self')$$,
  'passport numbers are not accepted yet (they will be stored only as a keyed hash)');

-- Assigning an unsure email, and learning the sender for next time
SELECT public.assign_mail_to_student('30000000-0000-4000-8000-0000000000a1', (SELECT id FROM public.students WHERE student_code = 'STU-0001'), true, 'parent');
SELECT t.check((SELECT match_status = 'matched' AND student_id = (SELECT id FROM public.students WHERE student_code = 'STU-0001')
                FROM public.mailroom_items WHERE id = '30000000-0000-4000-8000-0000000000a1'),
  'a counselor can file an unsure email under a student');
SELECT t.check(EXISTS (SELECT 1 FROM public.student_identifiers WHERE value = 'dad.new@example.com' AND relationship = 'parent'),
  'assigning can link the sender so their next email files itself');
SELECT t.check(EXISTS (SELECT 1 FROM public.audit_actions WHERE action = 'assigned' AND confirmation = 'STU-0001'),
  'the assignment is written to the audit log');

SELECT public.mark_mail_not_student('30000000-0000-4000-8000-0000000000a2');
SELECT t.check((SELECT match_status FROM public.mailroom_items WHERE id = '30000000-0000-4000-8000-0000000000a2') = 'not_student',
  'a counselor can mark an email as not a student email');

-- Merging needs the exact typed confirmation and keeps the old code as an alias
SELECT t.fails($$SELECT public.merge_students((SELECT id FROM public.students WHERE student_code = 'STU-0001'), (SELECT id FROM public.students WHERE student_code = 'STU-0002'), 'yes')$$,
  'merging without the typed confirmation is refused', 'MERGE STU-0002 INTO STU-0001');
SELECT public.merge_students((SELECT id FROM public.students WHERE student_code = 'STU-0001'), (SELECT id FROM public.students WHERE student_code = 'STU-0002'), 'MERGE STU-0002 INTO STU-0001');
SELECT t.check((SELECT status = 'merged' AND merged_into = (SELECT id FROM public.students WHERE student_code = 'STU-0001')
                FROM public.students WHERE student_code = 'STU-0002'),
  'after a merge the removed code still exists and points to the kept student');
SELECT t.check((SELECT count(*) FROM public.student_identifiers i JOIN public.students s ON s.id = i.student_id WHERE s.student_code = 'STU-0002') = 0,
  'a merge moves every linked address to the kept student');
SELECT t.check((SELECT student_code FROM public.create_student('20000000-0000-4000-8000-00000000000a', 'Rahul Verma')) = 'STU-0003',
  'codes are never reused after a merge (next is STU-0003)');
SELECT t.check(EXISTS (SELECT 1 FROM public.activity_log WHERE action = 'merged_student'), 'the merge is logged');

-- ---------------------------------------------------------------- Agency B counselor
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000b1', false);
SELECT t.check((SELECT student_code FROM public.create_student('20000000-0000-4000-8000-00000000000b', 'Neha Khan')) = 'STU-0001',
  'each agency counts its own students (Agency B also starts at STU-0001)');
SELECT t.check((SELECT count(*) FROM public.students) = 1, 'Agency B sees only its own student');
SELECT t.check((SELECT count(*) FROM public.student_identifiers) = 0, 'Agency B sees none of Agency A''s linked addresses');
SELECT t.check((SELECT count(*) FROM public.activity_log) = 1, 'Agency B sees only its own activity');
SELECT t.fails($$SELECT public.link_student_identifier((SELECT id FROM public.students LIMIT 1), 'email', 'x@example.com', 'self')
                 FROM (SELECT 1) one WHERE false
                 UNION ALL SELECT public.link_student_identifier('00000000-0000-0000-0000-000000000000', 'email', 'x@example.com', 'self')$$,
  'linking to a student that does not exist (or is in another agency) is refused');
SELECT t.fails($$SELECT public.assign_mail_to_student('30000000-0000-4000-8000-0000000000a2', (SELECT id FROM public.students LIMIT 1), false, 'self')$$,
  'Agency B cannot file Agency A''s email');

-- ---------------------------------------------------------------- Cross-agency and numbering edge cases
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a1', false);
SET ROLE authenticated;
SELECT t.fails($$SELECT public.assign_mail_to_student('30000000-0000-4000-8000-0000000000a2',
                   (SELECT id FROM public.students WHERE agency_id = '20000000-0000-4000-8000-00000000000b' LIMIT 1), false, 'self')$$,
  'an email can never be filed under a student of another agency');
RESET ROLE;
UPDATE public.agency_student_counters SET last_value = 9999 WHERE agency_id = '20000000-0000-4000-8000-00000000000a';
SELECT t.check(public.next_student_code('20000000-0000-4000-8000-00000000000a') = 'STU-10000', 'after STU-9999 comes STU-10000');

\o
\echo 'ALL STUDENT CHECKS PASSED'
