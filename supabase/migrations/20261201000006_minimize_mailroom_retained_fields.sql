ALTER TABLE public.mailroom_items
  ALTER COLUMN log_code DROP NOT NULL,
  ALTER COLUMN target_country SET DEFAULT '';

UPDATE public.mailroom_items
SET log_code = NULL,
    target_country = '',
    fault_code = NULL;

ALTER TABLE public.mailroom_items
  ADD CONSTRAINT mailroom_items_log_code_deprecated_null CHECK (log_code IS NULL),
  ADD CONSTRAINT mailroom_items_target_country_deprecated_empty CHECK (target_country = ''),
  ADD CONSTRAINT mailroom_items_fault_code_deprecated_null CHECK (fault_code IS NULL),
  ADD CONSTRAINT mailroom_items_fault_detail_short CHECK (fault_detail IS NULL OR char_length(fault_detail) <= 500);

COMMENT ON COLUMN public.mailroom_items.log_code IS 'DEPRECATED: opaque reference codes are not part of retained mail metadata.';
COMMENT ON COLUMN public.mailroom_items.target_country IS 'DEPRECATED: country data is not part of retained mail metadata.';
COMMENT ON COLUMN public.mailroom_items.fault_code IS 'DEPRECATED: use fault_detail for a short plain-language flag reason.';
COMMENT ON COLUMN public.mailroom_items.fault_detail IS 'Retained only as a short plain-language concern for human review.';