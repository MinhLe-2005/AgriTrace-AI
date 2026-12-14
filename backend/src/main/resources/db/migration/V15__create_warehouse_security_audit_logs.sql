CREATE TABLE IF NOT EXISTS wh_security_audit_logs (
    id UUID PRIMARY KEY,
    warehouse_id UUID,
    actor VARCHAR(254) NOT NULL,
    action VARCHAR(64) NOT NULL,
    outcome VARCHAR(16) NOT NULL,
    http_method VARCHAR(12),
    request_uri VARCHAR(300),
    client_ip VARCHAR(64),
    user_agent VARCHAR(300),
    detail VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wh_security_audit_logs_wh_created
    ON wh_security_audit_logs (warehouse_id, created_at DESC);
