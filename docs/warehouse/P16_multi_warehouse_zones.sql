BEGIN;

-- 1. Multi-warehouse metadata (code, region, province, warehouse_type, contact_phone, updated_at)
ALTER TABLE IF EXISTS warehouses
    ADD COLUMN IF NOT EXISTS code varchar(40),
    ADD COLUMN IF NOT EXISTS region varchar(60),
    ADD COLUMN IF NOT EXISTS province varchar(100),
    ADD COLUMN IF NOT EXISTS warehouse_type varchar(30) DEFAULT 'COLD_HUB',
    ADD COLUMN IF NOT EXISTS contact_phone varchar(30),
    ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

DO $$ BEGIN
    IF to_regclass('warehouses') IS NOT NULL THEN
        CREATE UNIQUE INDEX IF NOT EXISTS uk_warehouses_code
            ON warehouses (code)
            WHERE code IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_warehouses_region_active
            ON warehouses (region, active);
    END IF;
END $$;

-- 2. Warehouse zones / areas (Khu vực trong từng kho)
CREATE TABLE IF NOT EXISTS wh_zones (
    id uuid PRIMARY KEY,
    warehouse_id uuid NOT NULL REFERENCES warehouses(id),
    code varchar(40) NOT NULL,
    name varchar(150) NOT NULL,
    zone_type varchar(30) NOT NULL DEFAULT 'CHILLED',
    capacity_tons numeric(10,2),
    temp_min_c numeric(4,1) NOT NULL DEFAULT 2.0,
    temp_max_c numeric(4,1) NOT NULL DEFAULT 6.0,
    humidity_min numeric(4,1) NOT NULL DEFAULT 75.0,
    humidity_max numeric(4,1) NOT NULL DEFAULT 90.0,
    color_hex varchar(16) NOT NULL DEFAULT '#0f766e',
    description varchar(300),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uk_wh_zones_warehouse_code UNIQUE (warehouse_id, code),
    CONSTRAINT ck_wh_zones_code CHECK (code = upper(trim(code)) AND length(trim(code)) > 0),
    CONSTRAINT ck_wh_zones_capacity CHECK (capacity_tons IS NULL OR capacity_tons > 0),
    CONSTRAINT ck_wh_zones_temp CHECK (temp_min_c <= temp_max_c AND temp_min_c >= -99.9 AND temp_max_c <= 99.9),
    CONSTRAINT ck_wh_zones_humidity CHECK (humidity_min <= humidity_max AND humidity_min >= 0 AND humidity_max <= 100),
    CONSTRAINT ck_wh_zones_type CHECK (zone_type IN ('FROZEN', 'CHILLED', 'AMBIENT', 'QUARANTINE', 'RECEIVING', 'DISPATCH'))
);

CREATE INDEX IF NOT EXISTS idx_wh_zones_warehouse ON wh_zones (warehouse_id, active);

-- 3. Link storage_locations to wh_zones (nullable for backward compatibility)
ALTER TABLE IF EXISTS storage_locations
    ADD COLUMN IF NOT EXISTS zone_id uuid REFERENCES wh_zones(id);

CREATE INDEX IF NOT EXISTS idx_storage_locations_zone
    ON storage_locations (warehouse_id, zone_id);

-- 4. Fix wh_risk_alerts_type_check so EOD reconciliation & shortage alerts never fail
DO $$ BEGIN
    IF to_regclass('wh_risk_alerts') IS NOT NULL THEN
        ALTER TABLE wh_risk_alerts ALTER COLUMN lot_id TYPE varchar(255);
        ALTER TABLE wh_risk_alerts DROP CONSTRAINT IF EXISTS wh_risk_alerts_type_check;
        ALTER TABLE wh_risk_alerts ADD CONSTRAINT wh_risk_alerts_type_check CHECK (
            type IN (
                'EXPIRY',
                'STALE',
                'QUALITY_HOLD',
                'LOW_STOCK',
                'SENSOR_OFFLINE',
                'TEMPERATURE_HIGH',
                'TEMPERATURE_LOW',
                'HUMIDITY_HIGH',
                'HUMIDITY_LOW',
                'NEAR_EXPIRY_HIGH_STOCK',
                'SHELF_LIFE_LOW_HIGH_STOCK',
                'SHELF_LIFE_DATA_MISSING',
                'LEDGER_MISMATCH',
                'STALE_DRAFT',
                'STALE_RESERVATION',
                'LOGISTICS_DISCREPANCY',
                'SHORTAGE_ALERT'
            )
        );
    END IF;
END $$;

-- 5. Structured origin warehouse link on Distributor shipments
ALTER TABLE IF EXISTS agri_shipments
    ADD COLUMN IF NOT EXISTS origin_warehouse_id uuid;

DO $$ BEGIN
    IF to_regclass('agri_shipments') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_shipments_origin_warehouse
            ON agri_shipments (origin_warehouse_id, status);
    END IF;
END $$;

COMMIT;
