CREATE TABLE IF NOT EXISTS agri_cod_reconciliations (
    id BIGSERIAL PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES agri_orders(id),
    shipment_id BIGINT NOT NULL REFERENCES agri_shipments(id),
    expected_amount BIGINT NOT NULL DEFAULT 0,
    collected_amount BIGINT NOT NULL DEFAULT 0,
    handed_over_amount BIGINT NOT NULL DEFAULT 0,
    discrepancy_amount BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_COLLECTION',
    evidence TEXT,
    verified_by VARCHAR(254),
    verified_at TIMESTAMPTZ,
    note VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_cod_reconciliation_order_shipment UNIQUE (order_id, shipment_id)
);

CREATE TABLE IF NOT EXISTS agri_cold_chain_incidents (
    id BIGSERIAL PRIMARY KEY,
    incident_code VARCHAR(64) NOT NULL UNIQUE,
    shipment_item_id BIGINT NOT NULL REFERENCES agri_shipment_items(id),
    lot_code VARCHAR(64),
    order_item_id BIGINT NOT NULL REFERENCES agri_order_items(id),
    order_id BIGINT NOT NULL REFERENCES agri_orders(id),
    cod_reconciliation_id BIGINT REFERENCES agri_cod_reconciliations(id),
    return_shipment_id BIGINT REFERENCES agri_shipments(id),
    incident_type VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    evidence TEXT,
    issue_note VARCHAR(1000),
    decision VARCHAR(32),
    reviewed_by VARCHAR(254),
    reviewed_at TIMESTAMPTZ,
    inventory_adjustment_note VARCHAR(500),
    refund_amount BIGINT DEFAULT 0,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cod_rec_order ON agri_cod_reconciliations(order_id);
CREATE INDEX IF NOT EXISTS idx_cod_rec_shipment ON agri_cod_reconciliations(shipment_id);
CREATE INDEX IF NOT EXISTS idx_incident_shipment_item ON agri_cold_chain_incidents(shipment_item_id);
CREATE INDEX IF NOT EXISTS idx_incident_order ON agri_cold_chain_incidents(order_id);

