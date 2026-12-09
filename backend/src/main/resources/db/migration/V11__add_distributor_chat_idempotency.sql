ALTER TABLE distributor_shipment_messages
    ADD COLUMN IF NOT EXISTS client_message_id UUID;

-- A client must reuse this UUID if it falls back from STOMP to REST. A single
-- sender cannot persist the same client-side intent twice, even across tabs.
CREATE UNIQUE INDEX IF NOT EXISTS uq_distributor_shipment_messages_sender_client_message
    ON distributor_shipment_messages (lower(sender_email), client_message_id)
    WHERE client_message_id IS NOT NULL;
