package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Isolated Distributor shipment record. It intentionally does not alter the
 * existing Order entity so current order and customer flows remain unchanged.
 */
@Entity
@Table(name = "agri_shipments", indexes = {
        @Index(name = "idx_shipments_warehouse_status", columnList = "destination_warehouse_id,status")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Shipment {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 64)
    private String shipmentCode;

    @Column(length = 254)
    private String distributorEmail;

    @Column(columnDefinition = "TEXT")
    private String orderCodes;

    @Column(nullable = false, length = 128)
    private String driverName;

    @Column(length = 32)
    private String driverPhone;

    @Column(nullable = false, length = 64)
    private String vehicleNumber;

    @Column(nullable = false, length = 255)
    private String origin;

    @Column(nullable = false, length = 255)
    private String destination;

    @Column(nullable = false, length = 500)
    private String productSummary;

    @Column(length = 64)
    private String lotCode;

    private UUID originWarehouseId;

    private UUID destinationWarehouseId;

    @Column(precision = 16, scale = 3)
    private BigDecimal plannedQuantityKg;

    @Column(precision = 16, scale = 3)
    private BigDecimal receivedQuantityKg;

    @Builder.Default
    private Double temperatureC = 4.5;

    @Builder.Default
    @Column(nullable = false, length = 32)
    private String status = "PREPARING";

    private Instant dispatchTime;
    private Instant estimatedArrival;
    private Instant actualArrival;

    /**
     * Source of truth for shipment contents.  orderCodes is retained only for
     * older clients that have not moved to ShipmentItem yet.
     */
    @OneToMany(mappedBy = "shipment", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<ShipmentItem> items = new ArrayList<>();

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(nullable = false)
    private Instant updatedAt;
}
