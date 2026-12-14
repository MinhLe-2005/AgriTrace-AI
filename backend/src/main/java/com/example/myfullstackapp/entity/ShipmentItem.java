package com.example.myfullstackapp.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * The authoritative allocation of an OrderItem to a Shipment.  A line can be
 * split across multiple rows/trips and a trip can contain lines from many
 * orders.  Legacy Shipment.orderCodes is only a compatibility projection.
 */
@Entity
@Table(name = "agri_shipment_items", indexes = {
        @Index(name = "idx_shipment_items_shipment", columnList = "shipment_id"),
        @Index(name = "idx_shipment_items_order_item", columnList = "order_item_id"),
        @Index(name = "idx_shipment_items_lot_code", columnList = "lot_code"),
        @Index(name = "idx_shipment_items_qr_code", columnList = "qr_code"),
        @Index(name = "idx_shipment_items_source_warehouse", columnList = "source_warehouse_id")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ShipmentItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "shipment_id", nullable = false)
    @JsonIgnore
    private Shipment shipment;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "order_item_id", nullable = false)
    @JsonIgnore
    private OrderItem orderItem;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "source_warehouse_id")
    @JsonIgnore
    private Warehouse sourceWarehouse;

    @Column(name = "product_id", length = 64)
    private String productId;

    @Column(name = "lot_code", length = 64)
    private String lotCode;

    @Column(name = "qr_code", length = 255)
    private String qrCode;

    @Column(name = "scanned_qr_code", length = 255)
    private String scannedQrCode;

    @Column(name = "planned_quantity", nullable = false, precision = 16, scale = 3)
    private BigDecimal plannedQuantity;

    @Builder.Default
    @Column(name = "received_quantity", nullable = false, precision = 16, scale = 3)
    private BigDecimal receivedQuantity = BigDecimal.ZERO;

    @Builder.Default
    @Column(name = "damaged_quantity", nullable = false, precision = 16, scale = 3)
    private BigDecimal damagedQuantity = BigDecimal.ZERO;

    @Builder.Default
    @Column(name = "returned_quantity", nullable = false, precision = 16, scale = 3)
    private BigDecimal returnedQuantity = BigDecimal.ZERO;

    @Column(nullable = false, length = 32)
    private String unit;

    @Enumerated(EnumType.STRING)
    @Builder.Default
    @Column(name = "item_status", nullable = false, length = 32)
    private ShipmentItemStatus itemStatus = ShipmentItemStatus.ASSIGNED;

    @Column(name = "issue_code", length = 64)
    private String issueCode;

    @Column(name = "issue_note", length = 1000)
    private String issueNote;

    @Column(name = "proof_photo_url", columnDefinition = "TEXT")
    private String proofPhotoUrl;

    @Column(name = "received_at")
    private Instant receivedAt;

    /** Marks conservative records created from incomplete legacy CSV data. */
    @Builder.Default
    @Column(name = "legacy_backfill", nullable = false)
    private boolean legacyBackfill = false;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
