package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "agri_farmer_stock_movements")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FarmerStockMovement {

    @Id
    @Builder.Default
    private UUID id = UUID.randomUUID();

    @Column(name = "lot_id", nullable = false)
    private Long lotId;

    @Column(name = "lot_code", nullable = false, length = 64)
    private String lotCode;

    @Column(name = "product_name", nullable = false, length = 255)
    private String productName;

    @Column(name = "warehouse_name", length = 255)
    private String warehouseName;

    @Column(name = "type", nullable = false, length = 32)
    private String type;

    @Column(name = "delta_kg", nullable = false)
    private Double deltaKg;

    @Column(name = "balance_after_kg", nullable = false)
    private Double balanceAfterKg;

    @Column(name = "order_code", length = 64)
    private String orderCode;

    @Column(name = "actor", length = 255)
    private String actor;

    @Column(name = "occurred_at", nullable = false)
    @Builder.Default
    private Instant occurredAt = Instant.now();
}
