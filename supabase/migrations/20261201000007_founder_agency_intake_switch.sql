ALTER TABLE public.ledger_transactions
  ADD COLUMN intake_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN intake_started_at timestamptz;

ALTER TABLE public.ledger_transactions
  ADD CONSTRAINT ledger_transactions_intake_activation_consistent
  CHECK ((intake_enabled AND intake_started_at IS NOT NULL) OR (NOT intake_enabled AND intake_started_at IS NULL));

COMMENT ON COLUMN public.ledger_transactions.intake_enabled IS 'Founder-controlled intake switch; new agencies start disconnected.';
COMMENT ON COLUMN public.ledger_transactions.intake_started_at IS 'Fresh cutoff set each time intake is enabled; future processing must ignore earlier mail.';

CREATE OR REPLACE FUNCTION public.set_agency_intake(_transaction_id uuid, _enabled boolean)
RETURNS TABLE (intake_enabled boolean, intake_started_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  updated_enabled boolean;
  updated_started_at timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator access is required.';
  END IF;

  IF _enabled THEN
    UPDATE public.ledger_transactions AS ledger
    SET intake_enabled = true, intake_started_at = now()
    WHERE ledger.id = _transaction_id AND ledger.milestone_1_status = 'PAID'
    RETURNING ledger.intake_enabled, ledger.intake_started_at
    INTO updated_enabled, updated_started_at;

    IF NOT FOUND THEN
      IF EXISTS (SELECT 1 FROM public.ledger_transactions AS ledger WHERE ledger.id = _transaction_id) THEN
        RAISE EXCEPTION 'First onboarding milestone must be paid before connecting intake.';
      END IF;
      RAISE EXCEPTION 'Agency record was not found.';
    END IF;
  ELSE
    UPDATE public.ledger_transactions AS ledger
    SET intake_enabled = false, intake_started_at = NULL
    WHERE ledger.id = _transaction_id
    RETURNING ledger.intake_enabled, ledger.intake_started_at
    INTO updated_enabled, updated_started_at;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Agency record was not found.';
    END IF;
  END IF;

  RETURN QUERY SELECT updated_enabled, updated_started_at;
END;
$$;

REVOKE ALL ON FUNCTION public.set_agency_intake(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_agency_intake(uuid, boolean) TO authenticated;