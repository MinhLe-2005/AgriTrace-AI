-- P19: Defect evidence photo + Farmer 2-way defect confirmation / dispute workflow
-- Safe to re-run (idempotent)

ALTER TABLE wh_document_lines
    ADD COLUMN IF NOT EXISTS defect_evidence_url VARCHAR(500);

ALTER TABLE agri_harvest_lots
    ADD COLUMN IF NOT EXISTS defect_evidence_url VARCHAR(500),
    ADD COLUMN IF NOT EXISTS defect_ack_status VARCHAR(32),
    ADD COLUMN IF NOT EXISTS defect_ack_note VARCHAR(500),
    ADD COLUMN IF NOT EXISTS defect_ack_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS defect_resolution_note VARCHAR(500),
    ADD COLUMN IF NOT EXISTS defect_resolved_by VARCHAR(120),
    ADD COLUMN IF NOT EXISTS defect_resolved_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_agri_harvest_lots_defect_ack_status
    ON agri_harvest_lots (defect_ack_status)
    WHERE defect_ack_status IS NOT NULL;
