-- P18: Inbound defect/loss reconciliation + Farmer target warehouse routing
-- Safe to re-run (idempotent)

ALTER TABLE wh_document_lines
    ADD COLUMN IF NOT EXISTS damaged_kg NUMERIC(14, 3) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS defect_reason VARCHAR(500);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_wh_document_lines_damaged_nonneg'
    ) THEN
        ALTER TABLE wh_document_lines
            ADD CONSTRAINT chk_wh_document_lines_damaged_nonneg CHECK (damaged_kg >= 0);
    END IF;
END $$;

ALTER TABLE agri_harvest_lots
    ADD COLUMN IF NOT EXISTS target_warehouse_id UUID,
    ADD COLUMN IF NOT EXISTS received_good_kg DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS damaged_kg DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS defect_note VARCHAR(500);

CREATE INDEX IF NOT EXISTS idx_agri_harvest_lots_target_warehouse
    ON agri_harvest_lots (target_warehouse_id)
    WHERE target_warehouse_id IS NOT NULL;
