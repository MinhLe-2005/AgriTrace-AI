package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(
        name = "agri_cod_reconciliations",
        uniqueConstraints = @UniqueConstraint(name = "uk_cod_reconciliation_order_shipment", columnNames = {"order_id", "shipment_id"})
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CodReconciliation {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "order_id", nullable = false)
    private Long orderId;

    @Column(name = "shipment_id", nullable = false)
    private Long shipmentId;

    @Builder.Default
    @Column(name = "expected_amount", nullable = false)
    private Long expectedAmount = 0L;

    /** Snapshot of expectedAmount before any incident-driven refund adjustments.
     *  Null for records created before this feature; treated as current expectedAmount on first adjustment.
     */
    @Column(name = "original_expected_amount")
    private Long originalExpectedAmount;

    @Builder.Default
    @Column(name = "collected_amount", nullable = false)
    private Long collectedAmount = 0L;

    @Builder.Default
    @Column(name = "handed_over_amount", nullable = false)
    private Long handedOverAmount = 0L;

    @Builder.Default
    @Column(name = "discrepancy_amount", nullable = false)
    private Long discrepancyAmount = 0L;

    @Enumerated(EnumType.STRING)
    @Builder.Default
    @Column(nullable = false, length = 32)
    private CodReconciliationStatus status = CodReconciliationStatus.PENDING_COLLECTION;

    @Column(columnDefinition = "TEXT")
    private String evidence;

    @Column(name = "verified_by", length = 254)
    private String verifiedBy;

    @Column(name = "verified_at")
    private Instant verifiedAt;

    @Column(length = 1000)
    private String note;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}

