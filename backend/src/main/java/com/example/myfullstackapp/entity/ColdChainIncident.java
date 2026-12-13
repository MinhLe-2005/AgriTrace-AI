package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "agri_cold_chain_incidents")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ColdChainIncident {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "incident_code", nullable = false, unique = true, length = 64)
    private String incidentCode;

    @Column(name = "shipment_item_id", nullable = false)
    private Long shipmentItemId;

    @Column(name = "lot_code", length = 64)
    private String lotCode;

    @Column(name = "order_item_id", nullable = false)
    private Long orderItemId;

    @Column(name = "order_id", nullable = false)
    private Long orderId;

    @Column(name = "cod_reconciliation_id")
    private Long codReconciliationId;

    @Column(name = "return_shipment_id")
    private Long returnShipmentId;

    @Column(name = "incident_type", nullable = false, length = 32)
    private String incidentType;

    @Enumerated(EnumType.STRING)
    @Builder.Default
    @Column(nullable = false, length = 32)
    private ColdChainIncidentStatus status = ColdChainIncidentStatus.OPEN;

    @Column(columnDefinition = "TEXT")
    private String evidence;

    @Column(name = "issue_note", length = 1000)
    private String issueNote;

    @Enumerated(EnumType.STRING)
    @Column(length = 32)
    private ColdChainIncidentDecision decision;

    @Column(name = "reviewed_by", length = 254)
    private String reviewedBy;

    @Column(name = "reviewed_at")
    private Instant reviewedAt;

    @Column(name = "inventory_adjustment_note", length = 500)
    private String inventoryAdjustmentNote;

    @Builder.Default
    @Column(name = "refund_amount")
    private Long refundAmount = 0L;

    @Column(name = "closed_at")
    private Instant closedAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}

