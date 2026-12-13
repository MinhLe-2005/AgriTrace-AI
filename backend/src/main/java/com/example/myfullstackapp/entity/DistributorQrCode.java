package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;

/** QR records scoped to the Distributor module without changing legacy tables. */
@Entity
@Table(name = "agri_distributor_qr_codes")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DistributorQrCode {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 255)
    private String code;

    @Column(nullable = false, length = 64)
    private String batchCode;

    @Column(length = 64)
    private String shipmentCode;

    @Column(name = "shipment_item_id")
    private Long shipmentItemId;

    @Column(length = 64)
    private String productId;

    @Column(nullable = false, length = 254)
    private String generatedBy;

    @Builder.Default
    @Column(nullable = false)
    private boolean active = true;

    @Column(name = "expires_at")
    private Instant expiresAt;

    @Column(name = "used_at")
    private Instant usedAt;

    @Column(name = "used_by_shipment_item_id")
    private Long usedByShipmentItemId;

    @Builder.Default
    @Column(nullable = false)
    private Long scanCount = 0L;

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;
}
