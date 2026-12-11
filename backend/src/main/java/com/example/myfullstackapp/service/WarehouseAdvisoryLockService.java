package com.example.myfullstackapp.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.UUID;

/**
 * Coordinates background monitoring/alert evaluations and telemetry ingestion using PostgreSQL
 * transaction-scoped advisory locks instead of taking heavy SELECT FOR UPDATE locks on the parent
 * warehouses row (which would otherwise serialize customer checkout reservations and stock moves).
 */
@Service
public class WarehouseAdvisoryLockService {
    private static final Logger log = LoggerFactory.getLogger(WarehouseAdvisoryLockService.class);

    @Autowired(required = false)
    private JdbcTemplate jdbcTemplate;

    /**
     * Non-blocking transaction-scoped advisory lock. Returns {@code false} if another transaction
     * or app instance is already evaluating the same {@code (namespace, key)}.
     */
    public boolean tryLockTransaction(String namespace, UUID key) {
        if (jdbcTemplate == null || key == null) return true;
        try {
            Boolean acquired =
                    jdbcTemplate.queryForObject(
                            "SELECT pg_try_advisory_xact_lock(hashtext(?), hashtext(?))",
                            Boolean.class,
                            namespace,
                            key.toString());
            return Boolean.TRUE.equals(acquired);
        } catch (RuntimeException ex) {
            // Non-PostgreSQL test environments gracefully proceed without advisory lock.
            log.debug("Advisory try-lock skipped for {}:{}: {}", namespace, key, ex.getMessage());
            return true;
        }
    }

    /** Blocking transaction-scoped advisory lock for per-device telemetry idempotency. */
    public void lockTransaction(String namespace, UUID key) {
        if (jdbcTemplate == null || key == null) return;
        try {
            jdbcTemplate.queryForObject(
                    "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))",
                    Object.class,
                    namespace,
                    key.toString());
        } catch (RuntimeException ex) {
            log.debug("Advisory lock skipped for {}:{}: {}", namespace, key, ex.getMessage());
        }
    }
}
