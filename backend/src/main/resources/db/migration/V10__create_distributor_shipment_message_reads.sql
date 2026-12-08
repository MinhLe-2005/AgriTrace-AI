-- Read state belongs to a recipient, not to the message itself: one Distributor
-- message can be addressed to several Administrators independently.
CREATE TABLE distributor_shipment_message_reads (
    message_id UUID NOT NULL REFERENCES distributor_shipment_messages(id) ON DELETE CASCADE,
    recipient_email VARCHAR(254) NOT NULL,
    read_at TIMESTAMPTZ,
    PRIMARY KEY (message_id, recipient_email)
);

CREATE INDEX idx_distributor_message_reads_recipient_unread
    ON distributor_shipment_message_reads (recipient_email, message_id)
    WHERE read_at IS NULL;

CREATE INDEX idx_distributor_message_reads_recipient_read_at
    ON distributor_shipment_message_reads (recipient_email, read_at);

-- Backfill the exact recipient for legacy Admin -> Distributor messages.
-- Legacy records do not retain the Admin recipient snapshot for Distributor ->
-- Admin messages, so the currently active Admins are the closest safe snapshot.
DO $$
BEGIN
    -- agri_shipments was historically created by Hibernate in some deployments,
    -- so a clean Flyway schema may not have it when this migration is evaluated.
    IF to_regclass('public.agri_shipments') IS NOT NULL THEN
        INSERT INTO distributor_shipment_message_reads (message_id, recipient_email, read_at)
        SELECT message.id,
               lower(trim(shipment.distributor_email)),
               CASE WHEN message.is_read THEN message.sent_at ELSE NULL END
        FROM distributor_shipment_messages message
        JOIN agri_shipments shipment
          ON lower(shipment.shipment_code) = lower(message.shipment_code)
        WHERE message.sender_role = 'ADMIN'
          AND shipment.distributor_email IS NOT NULL
          AND trim(shipment.distributor_email) <> ''
        ON CONFLICT (message_id, recipient_email) DO NOTHING;
    END IF;
END $$;

INSERT INTO distributor_shipment_message_reads (message_id, recipient_email, read_at)
SELECT message.id,
       lower(trim(admin_user.email)),
       CASE WHEN message.is_read THEN message.sent_at ELSE NULL END
FROM distributor_shipment_messages message
JOIN user_roles user_role ON TRUE
JOIN roles role ON role.id = user_role.role_id AND role.name = 'ADMIN'
JOIN users admin_user ON admin_user.id = user_role.user_id AND admin_user.active = TRUE
WHERE message.sender_role = 'DISTRIBUTOR'
ON CONFLICT (message_id, recipient_email) DO NOTHING;

-- The legacy distributor_shipment_messages.is_read column remains temporarily
-- for compatibility with existing installations. New messages use this table
-- exclusively; do not write new business logic against the shared boolean.
