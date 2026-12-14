-- Per-line fulfilment is independent from the aggregate agri_orders.status.
ALTER TABLE agri_order_items
    ADD COLUMN IF NOT EXISTS fulfillment_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_WAREHOUSE';

CREATE TABLE IF NOT EXISTS agri_shipment_items (
    id BIGSERIAL PRIMARY KEY,
    shipment_id BIGINT NOT NULL REFERENCES agri_shipments(id),
    order_item_id BIGINT NOT NULL REFERENCES agri_order_items(id),
    source_warehouse_id UUID REFERENCES warehouses(id),
    product_id VARCHAR(64),
    lot_code VARCHAR(64),
    qr_code VARCHAR(255),
    planned_quantity NUMERIC(16,3) NOT NULL,
    received_quantity NUMERIC(16,3) NOT NULL DEFAULT 0,
    damaged_quantity NUMERIC(16,3) NOT NULL DEFAULT 0,
    returned_quantity NUMERIC(16,3) NOT NULL DEFAULT 0,
    unit VARCHAR(32) NOT NULL,
    item_status VARCHAR(32) NOT NULL DEFAULT 'ASSIGNED',
    issue_code VARCHAR(64),
    issue_note VARCHAR(1000),
    proof_photo_url TEXT,
    received_at TIMESTAMPTZ,
    legacy_backfill BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_shipment_item_planned_positive CHECK (planned_quantity > 0),
    CONSTRAINT chk_shipment_item_quantities_nonnegative CHECK (
        received_quantity >= 0 AND damaged_quantity >= 0 AND returned_quantity >= 0
    ),
    CONSTRAINT chk_shipment_item_quantities_within_plan CHECK (
        received_quantity + damaged_quantity + returned_quantity <= planned_quantity
    )
);

CREATE INDEX IF NOT EXISTS idx_shipment_items_shipment ON agri_shipment_items(shipment_id);
CREATE INDEX IF NOT EXISTS idx_shipment_items_order_item ON agri_shipment_items(order_item_id);
CREATE INDEX IF NOT EXISTS idx_shipment_items_lot_code ON agri_shipment_items(lot_code);
CREATE INDEX IF NOT EXISTS idx_shipment_items_qr_code ON agri_shipment_items(qr_code);
CREATE INDEX IF NOT EXISTS idx_shipment_items_source_warehouse ON agri_shipment_items(source_warehouse_id);

ALTER TABLE wh_document_lines
    ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT REFERENCES agri_shipment_items(id);
CREATE INDEX IF NOT EXISTS idx_wh_document_lines_shipment_item ON wh_document_lines(shipment_item_id);

-- Also covers databases where Hibernate created the table before Flyway was
-- enabled, so the business quantity invariants are never silently omitted.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_shipment_item_planned_positive'
                   AND conrelid = 'agri_shipment_items'::regclass) THEN
        ALTER TABLE agri_shipment_items
            ADD CONSTRAINT chk_shipment_item_planned_positive CHECK (planned_quantity > 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_shipment_item_quantities_nonnegative'
                   AND conrelid = 'agri_shipment_items'::regclass) THEN
        ALTER TABLE agri_shipment_items
            ADD CONSTRAINT chk_shipment_item_quantities_nonnegative
            CHECK (received_quantity >= 0 AND damaged_quantity >= 0 AND returned_quantity >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_shipment_item_quantities_within_plan'
                   AND conrelid = 'agri_shipment_items'::regclass) THEN
        ALTER TABLE agri_shipment_items
            ADD CONSTRAINT chk_shipment_item_quantities_within_plan
            CHECK (received_quantity + damaged_quantity + returned_quantity <= planned_quantity);
    END IF;
END $$;

-- Only backfill records that can be mapped without guessing a line item.  All
-- other historical CSV links remain legacy and must be reconciled explicitly.
INSERT INTO agri_shipment_items (
    shipment_id, order_item_id, product_id, lot_code, planned_quantity, unit,
    item_status, legacy_backfill, created_at, updated_at
)
SELECT s.id, oi.id, oi.product_id, s.lot_code, s.planned_quantity_kg,
       'kg', 'ASSIGNED', TRUE, NOW(), NOW()
FROM agri_shipments s
JOIN agri_orders o ON TRIM(s.order_codes) = o.order_code
JOIN agri_order_items oi ON oi.order_id = o.id
WHERE s.order_codes IS NOT NULL
  AND s.order_codes NOT LIKE '%,%'
  AND s.planned_quantity_kg IS NOT NULL
  AND s.planned_quantity_kg > 0
  AND (SELECT COUNT(*) FROM agri_order_items only_item WHERE only_item.order_id = o.id) = 1
  AND NOT EXISTS (SELECT 1 FROM agri_shipment_items si WHERE si.shipment_id = s.id);
