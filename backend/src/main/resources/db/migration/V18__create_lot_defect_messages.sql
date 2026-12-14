CREATE TABLE IF NOT EXISTS lot_defect_messages (
    id UUID PRIMARY KEY,
    lot_code VARCHAR(120) NOT NULL,
    warehouse_id UUID,
    sender_role VARCHAR(32) NOT NULL,
    sender_id VARCHAR(120),
    sender_name VARCHAR(160) NOT NULL,
    message TEXT,
    image_urls_json TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lot_defect_messages_lot_created
    ON lot_defect_messages (UPPER(lot_code), created_at ASC);
