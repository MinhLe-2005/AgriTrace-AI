package com.example.myfullstackapp.entity;

import jakarta.persistence.*;

import lombok.*;

import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(
        name = "wh_security_audit_logs",
        indexes =
                @Index(
                        name = "idx_wh_security_audit_logs_wh_created",
                        columnList = "warehouse_id, created_at"))
@Getter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class WarehouseSecurityAuditLog {
    @Id
    @Builder.Default
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id = UUID.randomUUID();

    @Column(name = "warehouse_id", updatable = false)
    private UUID warehouseId;

    @Column(name = "actor", nullable = false, length = 254, updatable = false)
    private String actor;

    @Column(name = "action", nullable = false, length = 64, updatable = false)
    private String action;

    @Column(name = "outcome", nullable = false, length = 16, updatable = false)
    private String outcome;

    @Column(name = "http_method", length = 12, updatable = false)
    private String httpMethod;

    @Column(name = "request_uri", length = 300, updatable = false)
    private String requestUri;

    @Column(name = "client_ip", length = 64, updatable = false)
    private String clientIp;

    @Column(name = "user_agent", length = 300, updatable = false)
    private String userAgent;

    @Column(name = "detail", length = 1000, updatable = false)
    private String detail;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
