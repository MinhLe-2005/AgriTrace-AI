-- V13: Link warehouse outbound document lines to shipment items (PR #75).
-- Extracted from V12 to avoid checksum failures on databases that already
-- ran V12 from PR #74. Any database that ran the V12 from PR #75 (which
-- included these lines) will skip this file gracefully via IF NOT EXISTS.

ALTER TABLE wh_document_lines
    ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT REFERENCES agri_shipment_items(id);

CREATE INDEX IF NOT EXISTS idx_wh_document_lines_shipment_item
    ON wh_document_lines(shipment_item_id);
