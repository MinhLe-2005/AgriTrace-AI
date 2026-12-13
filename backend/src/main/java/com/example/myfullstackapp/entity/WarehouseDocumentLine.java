package com.example.myfullstackapp.entity;

import jakarta.persistence.*;

import lombok.*;

import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "wh_document_lines")
@Getter
@Setter
@NoArgsConstructor
public class WarehouseDocumentLine {
    @Id
    private UUID id = UUID.randomUUID();

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "document_id", nullable = false)
    private WarehouseDocument document;

    /**
     * Immutable operational trace from an outbound warehouse line to the
     * precise order-line allocation carried by a shipment.  Legacy documents
     * created before ShipmentItem intentionally keep this nullable.
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "shipment_item_id")
    private ShipmentItem shipmentItem;

    @Column(nullable = false)
    private String lotId;

    @Column(nullable = false)
    private UUID locationId;

    private UUID targetLocationId;

    @Column(nullable = false, precision = 14, scale = 3)
    private BigDecimal quantityKg;

    @Column(nullable = false, precision = 14, scale = 3)
    private BigDecimal receivedQuantityKg = BigDecimal.ZERO;

    @Column(precision = 14, scale = 3)
    private BigDecimal expectedKg;

    private Long expectedVersion;

    @Column(name = "damaged_kg", nullable = false, precision = 14, scale = 3)
    private BigDecimal damagedKg = BigDecimal.ZERO;

    @Column(name = "defect_reason", length = 500)
    private String defectReason;

    @Column(name = "defect_evidence_url", length = 500)
    private String defectEvidenceUrl;
}
