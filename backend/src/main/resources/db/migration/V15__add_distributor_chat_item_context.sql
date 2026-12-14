ALTER TABLE distributor_shipment_messages ADD COLUMN IF NOT EXISTS order_code VARCHAR(64);
ALTER TABLE distributor_shipment_messages ADD COLUMN IF NOT EXISTS order_item_id BIGINT;
ALTER TABLE distributor_shipment_messages ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT;
ALTER TABLE distributor_shipment_messages ADD COLUMN IF NOT EXISTS lot_code VARCHAR(64);
ALTER TABLE distributor_shipment_messages ADD COLUMN IF NOT EXISTS message_type VARCHAR(32) NOT NULL DEFAULT 'USER';

CREATE INDEX IF NOT EXISTS idx_distributor_chat_messages_shipment_item
    ON distributor_shipment_messages(shipment_item_id);
CREATE INDEX IF NOT EXISTS idx_distributor_chat_messages_lot
    ON distributor_shipment_messages(lot_code);
