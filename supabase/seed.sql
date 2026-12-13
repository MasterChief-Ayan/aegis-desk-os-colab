-- Demo data for LOCAL DEVELOPMENT ONLY.
-- `supabase db reset` loads this file on your machine. `supabase db push` does NOT send it
-- to the real project, so these demo rows never reach a real agency.

INSERT INTO public.agencies (id, name, authorized_domain)
VALUES ('00000000-0000-4000-8000-000000000001', 'Demo Agency', 'demo-agency.example');

INSERT INTO public.ledger_transactions (agency_id, agency_name, authorized_domain)
VALUES ('00000000-0000-4000-8000-000000000001', 'Demo Agency', 'demo-agency.example');

INSERT INTO public.mailroom_items (agency_id, counselor_email, subject, folder_key, fault_detail, status) VALUES
('00000000-0000-4000-8000-000000000001', 'admissions@northstar.example', 'Application received — Fall intake, MSc Finance', 'verified', NULL, 'sorted'),
('00000000-0000-4000-8000-000000000001', 'office@cedarbridge.example', 'Transcript follow-up — revised academic record', 'verified', NULL, 'sorted'),
('00000000-0000-4000-8000-000000000001', 'enquiries@meridianpath.example', 'Question on scholarship eligibility and timing', 'general', NULL, 'sorted'),
('00000000-0000-4000-8000-000000000001', 'counsel@brightway.example', 'Fee payment confirmation — applicant reference 4482', 'general', NULL, 'sorted'),
('00000000-0000-4000-8000-000000000001', 'processing@atlasadvisory.example', 'Urgent: updated statement attached to the application', 'flagged', 'Medium concern: one balance figure looks different from the rest of the statement. Please check the original.', 'flagged'),
('00000000-0000-4000-8000-000000000001', 'cases@oakandash.example', 'Identity page details require source verification', 'review', 'The document source could not be confirmed. Please check the original.', 'review'),
('00000000-0000-4000-8000-000000000001', 'admissions@northstar.example', 'Request to correct a date on submitted records', 'flagged', 'A corrected date differs from the earlier record. Please check both.', 'flagged'),
('00000000-0000-4000-8000-000000000001', 'team@harbourpoint.example', 'Please confirm receipt of the updated application', 'review', 'More context is needed before this item can be cleared.', 'review');

-- Demo students (local only). The counter is set so the next new student gets STU-0003.
INSERT INTO public.students (id, agency_id, student_code, display_name) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', 'STU-0001', 'Priya Sharma'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-000000000001', 'STU-0002', 'Rahul Verma');
INSERT INTO public.agency_student_counters (agency_id, last_value) VALUES ('00000000-0000-4000-8000-000000000001', 2);
INSERT INTO public.student_identifiers (agency_id, student_id, type, value, relationship) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000e1', 'email', 'priya.demo@example.com', 'self'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000e2', 'email', 'rahul.demo@example.com', 'self');
-- The demo mail items above arrive as "unsure", so they show in the "Unmatched, please assign" box.

-- After signing in locally, make yourself founder and add yourself to the demo agency:
--   INSERT INTO public.user_roles (user_id, role) SELECT id, 'admin' FROM auth.users WHERE email = 'you@example.com';
--   INSERT INTO public.agency_members (agency_id, user_id, role)
--     SELECT '00000000-0000-4000-8000-000000000001', id, 'agency_admin' FROM auth.users WHERE email = 'you@example.com';
