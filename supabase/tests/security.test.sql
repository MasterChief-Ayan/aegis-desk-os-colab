-- Security tests for agency separation and logged actions.
-- Run with scripts/test-db.sh. Each check acts as a different signed-in user and fails
-- loudly (the script stops) if the database allows something it should not.
\set ON_ERROR_STOP on

-- ---------------------------------------------------------------------------
-- Setup (as the database owner): two agencies, a founder, two counselors, a stranger
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-4000-8000-00000000000f', 'founder@aegis.example'),
  ('10000000-0000-4000-8000-0000000000a1', 'counselor@agency-a.example'),
  ('10000000-0000-4000-8000-0000000000b1', 'counselor@agency-b.example'),
  ('10000000-0000-4000-8000-0000000000ff', 'stranger@internet.example');

INSERT INTO public.user_roles (user_id, role) VALUES ('10000000-0000-4000-8000-00000000000f', 'admin');

INSERT INTO public.agencies (id, name, authorized_domain) VALUES
  ('20000000-0000-4000-8000-00000000000a', 'Agency A', 'agency-a.example'),
  ('20000000-0000-4000-8000-00000000000b', 'Agency B', 'agency-b.example');

INSERT INTO public.agency_members (agency_id, user_id, role) VALUES
  ('20000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-0000000000a1', 'counselor'),
  ('20000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-0000000000b1', 'counselor');

INSERT INTO public.mailroom_items (id, agency_id, counselor_email, subject, status) VALUES
  ('30000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-00000000000a', 'x@a.example', 'A mail 1', 'received'),
  ('30000000-0000-4000-8000-0000000000a2', '20000000-0000-4000-8000-00000000000a', 'x@a.example', 'A mail 2', 'received'),
  ('30000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-00000000000b', 'x@b.example', 'B mail 1', 'received');

INSERT INTO public.custom_folders (id, created_by, name, rule, agency_id) VALUES
  ('40000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1', 'A folder', 'rule for agency A', '20000000-0000-4000-8000-00000000000a');

CREATE SCHEMA IF NOT EXISTS t;
CREATE OR REPLACE FUNCTION t.check(ok boolean, what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF;
  RAISE NOTICE 'ok  - %', what;
END $$;
GRANT USAGE ON SCHEMA t TO anon, authenticated;
GRANT EXECUTE ON FUNCTION t.check(boolean, text) TO anon, authenticated;

-- Signing up no longer hands out any role (problem 1 and 6).
INSERT INTO auth.users (id, email) VALUES ('10000000-0000-4000-8000-0000000000ee', 'founder@example.invalid');
SELECT t.check(NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = '10000000-0000-4000-8000-0000000000ee'),
  'a new sign-up (even the old hard-coded founder email) gets no role automatically');

-- ---------------------------------------------------------------------------
-- A stranger who signed up but belongs to no agency (problem 1)
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000ff', false);

SELECT t.check((SELECT count(*) FROM public.mailroom_items) = 0, 'stranger sees no mail items');
SELECT t.check((SELECT count(*) FROM public.agencies) = 0, 'stranger sees no agencies');
SELECT t.check((SELECT count(*) FROM public.custom_folders) = 0, 'stranger sees no folders');
SELECT t.check((SELECT count(*) FROM public.audit_actions) = 0, 'stranger sees no audit log');

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    INSERT INTO public.custom_folders (created_by, name, rule, agency_id)
    VALUES ('10000000-0000-4000-8000-0000000000ff', 'sneaky', 'sneaky rule here', '20000000-0000-4000-8000-00000000000a');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'stranger cannot create a folder inside Agency A');
END $$;

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    INSERT INTO public.user_roles (user_id, role) VALUES ('10000000-0000-4000-8000-0000000000ff', 'admin');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'stranger cannot make themselves admin');
END $$;

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    INSERT INTO public.agency_members (agency_id, user_id) VALUES ('20000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-0000000000ff');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'stranger cannot add themselves to an agency');
END $$;

-- ---------------------------------------------------------------------------
-- Counselor of Agency A (problem 2: agencies are separated)
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000a1', false);

SELECT t.check((SELECT count(*) FROM public.mailroom_items) = 2, 'Agency A counselor sees exactly Agency A''s 2 items');
SELECT t.check(NOT EXISTS (SELECT 1 FROM public.mailroom_items WHERE id = '30000000-0000-4000-8000-0000000000b1'),
  'Agency A counselor cannot see Agency B''s item, even by its id');
SELECT t.check((SELECT count(*) FROM public.agencies) = 1, 'Agency A counselor sees only their own agency');

-- Problem 3: no deleting, no direct edits
DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    DELETE FROM public.mailroom_items WHERE id = '30000000-0000-4000-8000-0000000000a1';
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot delete a mail item');
END $$;

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    UPDATE public.mailroom_items SET status = 'approved' WHERE id = '30000000-0000-4000-8000-0000000000a1';
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot mark an item approved without the logged approval');
END $$;

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation, agency_id)
    VALUES ('30000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1', 'approved', 'fake', '20000000-0000-4000-8000-00000000000a');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot write fake audit entries');
END $$;

-- Logged approval works inside their own agency
SELECT public.approve_mailroom_item('30000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1',
  'I reviewed this item and accept responsibility for recording this decision.');
SELECT t.check((SELECT status FROM public.mailroom_items WHERE id = '30000000-0000-4000-8000-0000000000a1') = 'approved',
  'counselor can approve their own agency''s item through the logged approval');
SELECT t.check((SELECT count(*) FROM public.audit_actions WHERE action = 'approved') = 1, 'the approval was written to the audit log');

-- ...but not another agency's item
DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    PERFORM public.approve_mailroom_item('30000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-0000000000a1',
      'I reviewed this item and accept responsibility for recording this decision.');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot approve Agency B''s item');
END $$;

-- Archive instead of delete
SELECT public.archive_mailroom_item('30000000-0000-4000-8000-0000000000a2', 'Duplicate of an earlier email');
SELECT t.check((SELECT archived_at IS NOT NULL FROM public.mailroom_items WHERE id = '30000000-0000-4000-8000-0000000000a2'),
  'counselor can archive an item (it is kept, not deleted)');
SELECT t.check((SELECT count(*) FROM public.audit_actions WHERE action = 'archived') = 1, 'the archive was written to the audit log');

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    PERFORM public.archive_mailroom_item('30000000-0000-4000-8000-0000000000b1', 'trying another agency');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot archive Agency B''s item');
END $$;

-- Folders stay in their agency
DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    UPDATE public.custom_folders SET agency_id = '20000000-0000-4000-8000-00000000000b'
    WHERE id = '40000000-0000-4000-8000-0000000000a1';
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'a folder cannot be moved into another agency');
END $$;

-- Only the founder creates agencies or adds members
DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    PERFORM public.create_agency_record('Fake Agency', 'fake.example', 'PAID', 'PAID', '₹0');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot create an agency');
END $$;

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    PERFORM public.add_agency_member('20000000-0000-4000-8000-00000000000b', 'counselor@agency-a.example', 'agency_admin');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'counselor cannot add themselves to Agency B');
END $$;

-- ---------------------------------------------------------------------------
-- Counselor of Agency B
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000b1', false);
SELECT t.check((SELECT count(*) FROM public.mailroom_items) = 1, 'Agency B counselor sees only Agency B''s item');
SELECT t.check((SELECT count(*) FROM public.audit_actions) = 0, 'Agency B counselor cannot see Agency A''s audit log');
SELECT t.check((SELECT count(*) FROM public.custom_folders) = 0, 'Agency B counselor cannot see Agency A''s folders');

-- ---------------------------------------------------------------------------
-- Founder
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-00000000000f', false);
SELECT t.check((SELECT count(*) FROM public.mailroom_items) = 0,
  'founder cannot read agencies'' student mail (privacy), only the ledger');
SELECT t.check((SELECT count(*) FROM public.agencies) = 2, 'founder sees all agencies');

SELECT t.check((SELECT count(*) FROM public.create_agency_record('Agency C', 'Agency-C.example', 'PAID', 'PENDING', '₹99,000')) = 1,
  'founder can create an agency and its ledger row together');
SELECT t.check((SELECT authorized_domain FROM public.agencies WHERE name = 'Agency C') = 'agency-c.example',
  'agency domains are stored in lowercase');

SELECT public.add_agency_member((SELECT id FROM public.agencies WHERE name = 'Agency C'), 'counselor@agency-b.example', 'agency_admin');
SELECT t.check(EXISTS (SELECT 1 FROM public.agency_members m JOIN public.agencies a ON a.id = m.agency_id
                       WHERE a.name = 'Agency C' AND m.user_id = '10000000-0000-4000-8000-0000000000b1'),
  'founder can add an invited person to an agency');

DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    PERFORM public.add_agency_member('20000000-0000-4000-8000-00000000000a', 'nobody@nowhere.example', 'counselor');
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'adding someone who was never invited is refused with a clear error');
END $$;

-- ---------------------------------------------------------------------------
-- Not signed in at all
-- ---------------------------------------------------------------------------
RESET ROLE;
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', false);
DO $$ DECLARE blocked boolean := false; BEGIN
  BEGIN
    PERFORM count(*) FROM public.mailroom_items;
  EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM t.check(blocked, 'a visitor who is not signed in cannot read mail items');
END $$;
RESET ROLE;

\o
\echo 'ALL SECURITY CHECKS PASSED'
