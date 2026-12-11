BEGIN;

-- 1. Composite unique key on wh_zones so child tables can reference (zone_id, warehouse_id)
DO $$ BEGIN
    IF to_regclass('wh_zones') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM pg_constraint
           WHERE conrelid = 'wh_zones'::regclass
             AND conname = 'uk_wh_zones_identity'
       ) THEN
        ALTER TABLE wh_zones ADD CONSTRAINT uk_wh_zones_identity UNIQUE (id, warehouse_id);
    END IF;
END $$;

-- 2. Zone-scoped IoT sensor devices, readings, and monitoring rules
ALTER TABLE IF EXISTS wh_sensor_devices
    ADD COLUMN IF NOT EXISTS zone_id uuid;

ALTER TABLE IF EXISTS wh_sensor_readings
    ADD COLUMN IF NOT EXISTS zone_id uuid;

ALTER TABLE IF EXISTS wh_monitoring_rules
    ADD COLUMN IF NOT EXISTS zone_id uuid;

DO $$ BEGIN
    IF to_regclass('wh_sensor_devices') IS NOT NULL AND to_regclass('wh_zones') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'wh_sensor_devices'::regclass
              AND conname = 'fk_wh_sensor_devices_zone'
        ) THEN
            ALTER TABLE wh_sensor_devices
                ADD CONSTRAINT fk_wh_sensor_devices_zone
                FOREIGN KEY (zone_id, warehouse_id) REFERENCES wh_zones (id, warehouse_id);
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'wh_sensor_devices'::regclass
              AND conname = 'ck_wh_sensor_scope_exclusive'
        ) THEN
            ALTER TABLE wh_sensor_devices
                ADD CONSTRAINT ck_wh_sensor_scope_exclusive
                CHECK (NOT (zone_id IS NOT NULL AND location_id IS NOT NULL));
        END IF;

        DROP INDEX IF EXISTS uk_wh_active_sensor_scope;
        CREATE UNIQUE INDEX IF NOT EXISTS uk_wh_active_sensor_scope
            ON wh_sensor_devices (
                warehouse_id,
                COALESCE(zone_id, '00000000-0000-0000-0000-000000000000'::uuid),
                COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)
            )
            WHERE active;

        CREATE INDEX IF NOT EXISTS idx_wh_sensor_devices_zone
            ON wh_sensor_devices (warehouse_id, zone_id)
            WHERE zone_id IS NOT NULL;
    END IF;

    IF to_regclass('wh_sensor_readings') IS NOT NULL AND to_regclass('wh_zones') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'wh_sensor_readings'::regclass
              AND conname = 'fk_wh_sensor_readings_zone'
        ) THEN
            ALTER TABLE wh_sensor_readings
                ADD CONSTRAINT fk_wh_sensor_readings_zone
                FOREIGN KEY (zone_id, warehouse_id) REFERENCES wh_zones (id, warehouse_id);
        END IF;

        CREATE INDEX IF NOT EXISTS idx_wh_sensor_readings_zone
            ON wh_sensor_readings (warehouse_id, zone_id, recorded_at DESC)
            WHERE zone_id IS NOT NULL;
    END IF;

    IF to_regclass('wh_monitoring_rules') IS NOT NULL AND to_regclass('wh_zones') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'wh_monitoring_rules'::regclass
              AND conname = 'fk_wh_monitoring_rules_zone'
        ) THEN
            ALTER TABLE wh_monitoring_rules
                ADD CONSTRAINT fk_wh_monitoring_rules_zone
                FOREIGN KEY (zone_id, warehouse_id) REFERENCES wh_zones (id, warehouse_id);
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'wh_monitoring_rules'::regclass
              AND conname = 'ck_wh_monitor_rule_scope_exclusive'
        ) THEN
            ALTER TABLE wh_monitoring_rules
                ADD CONSTRAINT ck_wh_monitor_rule_scope_exclusive
                CHECK (NOT (zone_id IS NOT NULL AND location_id IS NOT NULL));
        END IF;

        CREATE INDEX IF NOT EXISTS idx_wh_monitoring_rules_zone
            ON wh_monitoring_rules (warehouse_id, zone_id)
            WHERE zone_id IS NOT NULL;
    END IF;
END $$;

-- 3. Warehouse-scoped RBAC staff assignments
CREATE TABLE IF NOT EXISTS wh_user_assignments (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    warehouse_id uuid NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    access_role varchar(20) NOT NULL DEFAULT 'OPERATOR',
    assigned_by varchar(254) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uk_wh_user_assignment UNIQUE (user_id, warehouse_id),
    CONSTRAINT ck_wh_user_assignment_role CHECK (access_role IN ('MANAGER', 'OPERATOR', 'VIEWER'))
);

CREATE INDEX IF NOT EXISTS idx_wh_user_assignments_user
    ON wh_user_assignments (user_id);

CREATE INDEX IF NOT EXISTS idx_wh_user_assignments_warehouse
    ON wh_user_assignments (warehouse_id);

-- Backfill MANAGER assignment for existing warehouses that already have a manager_id
INSERT INTO wh_user_assignments (id, user_id, warehouse_id, access_role, assigned_by, created_at)
SELECT
    md5(w.manager_id::text || ':' || w.id::text)::uuid,
    w.manager_id,
    w.id,
    'MANAGER',
    'MIGRATION_P17',
    now()
FROM warehouses w
WHERE w.manager_id IS NOT NULL
ON CONFLICT (user_id, warehouse_id) DO NOTHING;

-- 4. Partial performance indexes for multi-warehouse network queries and zone capacity checks
DO $$ BEGIN
    IF to_regclass('wh_stock_balances') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_wh_balances_warehouse_nonzero
            ON wh_stock_balances (warehouse_id, location_id)
            WHERE quantity_kg > 0;
    END IF;

    IF to_regclass('wh_documents') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_wh_documents_target_transfer_status
            ON wh_documents (target_warehouse_id, type, status)
            WHERE target_warehouse_id IS NOT NULL;
    END IF;
END $$;

COMMIT;
