package com.example.myfullstackapp.entity;

import jakarta.persistence.*;

import lombok.*;

import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;
import java.util.*;

@Entity
@Table(name = "wh_documents")
@Getter
@Setter
@NoArgsConstructor
public class WarehouseDocument {
    public enum Type {
        INBOUND,
        OUTBOUND,
        COUNT,
        ADJUSTMENT,
        TRANSFER,
        RETURN_IN,
        DISPOSAL
    }

    public enum Status {
        DRAFT,
        CONFIRMED,
        CANCELLED,
        HANDED_OVER,
        IN_TRANSIT,
        RECEIVED
    }

    @Id
    private UUID id = UUID.randomUUID();

    @Column(nullable = false)
    private UUID warehouseId;

    private UUID targetWarehouseId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Type type;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status = Status.DRAFT;

    @Column(name = "in_transit")
    private Boolean inTransit = false;

    private UUID reservationId;

    @Column(length = 500)
    private String note;

    @Column(length = 150)
    private String handoverReference;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "handover_shipment_id")
    private Shipment handoverShipment;

    @Column(length = 254)
    private String handoverBy;

    private Instant handedOverAt;

    @Column(length = 254)
    private String receivedBy;

    private Instant receivedAt;

    @Column(length = 500)
    private String receivingNote;

    @Column(nullable = false, length = 254)
    private String createdBy;

    @Column(length = 254)
    private String confirmedBy;

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    private Instant confirmedAt;

    @org.hibernate.annotations.BatchSize(size = 100)
    @OneToMany(mappedBy = "document", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id ASC")
    private List<WarehouseDocumentLine> lines = new ArrayList<>();
}
