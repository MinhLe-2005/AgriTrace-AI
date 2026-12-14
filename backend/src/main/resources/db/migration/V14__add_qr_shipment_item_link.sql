ALTER TABLE agri_shipment_items
    ADD COLUMN IF NOT EXISTS scanned_qr_code VARCHAR(255);

ALTER TABLE agri_distributor_qr_codes
    ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT REFERENCES agri_shipment_items(id),
    ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS used_by_shipment_item_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_distributor_qr_codes_shipment_item
    ON agri_distributor_qr_codes(shipment_item_id);

