BEGIN;

-- Nullable links keep existing rows readable until their business records are reconciled.
ALTER TABLE IF EXISTS agri_harvest_lots
    ADD COLUMN IF NOT EXISTS product_id varchar(64);

ALTER TABLE IF EXISTS agri_products
    ADD COLUMN IF NOT EXISTS unit_weight_kg double precision;

ALTER TABLE IF EXISTS agri_order_items
    ADD COLUMN IF NOT EXISTS product_id varchar(64),
    ADD COLUMN IF NOT EXISTS legacy_stock_name varchar(255),
    ADD COLUMN IF NOT EXISTS ordered_unit varchar(32),
    ADD COLUMN IF NOT EXISTS lot_codes varchar(500);

ALTER TABLE IF EXISTS agri_shipments
    ADD COLUMN IF NOT EXISTS destination_warehouse_id uuid,
    ADD COLUMN IF NOT EXISTS planned_quantity_kg numeric(16,3),
    ADD COLUMN IF NOT EXISTS received_quantity_kg numeric(16,3);

DO $$ BEGIN
    IF to_regclass('agri_shipments') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_shipments_warehouse_status
            ON agri_shipments (destination_warehouse_id, status);
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
                       WHERE conrelid = 'agri_shipments'::regclass AND conname = 'ck_shipment_receipt_quantity') THEN
            ALTER TABLE agri_shipments ADD CONSTRAINT ck_shipment_receipt_quantity CHECK (
                (planned_quantity_kg IS NULL AND received_quantity_kg IS NULL)
                OR (planned_quantity_kg IS NOT NULL AND planned_quantity_kg > 0
                    AND destination_warehouse_id IS NOT NULL
                    AND received_quantity_kg IS NOT NULL
                    AND received_quantity_kg BETWEEN 0 AND planned_quantity_kg)
            );
        END IF;
    END IF;
END $$;

COMMIT;
