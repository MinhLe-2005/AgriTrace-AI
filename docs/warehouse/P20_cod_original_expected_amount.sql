-- P20: Add original_expected_amount to agri_cod_reconciliations
-- This column snapshots the expectedAmount before any incident-driven refund adjustments,
-- enabling idempotent re-calls to adjustCodAndRefund without compounding deductions.

ALTER TABLE agri_cod_reconciliations
    ADD COLUMN IF NOT EXISTS original_expected_amount BIGINT NULL;

COMMENT ON COLUMN agri_cod_reconciliations.original_expected_amount
    IS 'Snapshot of expected_amount before the first incident refund adjustment. NULL for pre-feature rows; set once on first adjustment.';
