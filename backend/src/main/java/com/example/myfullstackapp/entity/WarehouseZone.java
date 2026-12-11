package com.example.myfullstackapp.entity;

import jakarta.persistence.*;

import lombok.*;

import org.hibernate.annotations.Check;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(
        name = "wh_zones",
        uniqueConstraints =
                @UniqueConstraint(
                        name = "uk_wh_zones_warehouse_code",
                        columnNames = {"warehouse_id", "code"}))
@Check(
        constraints =
                "(capacity_tons IS NULL OR capacity_tons > 0) AND temp_min_c <= temp_max_c"
                        + " AND humidity_min <= humidity_max AND code = upper(trim(code))"
                        + " AND length(trim(code)) > 0")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class WarehouseZone {
    @Id
    @Builder.Default
    private UUID id = UUID.randomUUID();

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "warehouse_id", nullable = false)
    private Warehouse warehouse;

    @Column(nullable = false, length = 40)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Builder.Default
    @Column(name = "zone_type", nullable = false, length = 30)
    private String zoneType = "CHILLED";

    @Column(name = "capacity_tons", precision = 10, scale = 2)
    private BigDecimal capacityTons;

    @Builder.Default
    @Column(name = "temp_min_c", nullable = false, precision = 4, scale = 1)
    private BigDecimal tempMinC = new BigDecimal("2.0");

    @Builder.Default
    @Column(name = "temp_max_c", nullable = false, precision = 4, scale = 1)
    private BigDecimal tempMaxC = new BigDecimal("6.0");

    @Builder.Default
    @Column(name = "humidity_min", nullable = false, precision = 4, scale = 1)
    private BigDecimal humidityMin = new BigDecimal("75.0");

    @Builder.Default
    @Column(name = "humidity_max", nullable = false, precision = 4, scale = 1)
    private BigDecimal humidityMax = new BigDecimal("90.0");

    @Builder.Default
    @Column(name = "color_hex", nullable = false, length = 16)
    private String colorHex = "#0f766e";

    @Column(length = 300)
    private String description;

    @Builder.Default
    @Column(nullable = false)
    private boolean active = true;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public boolean isQuarantine() {
        return "QUARANTINE".equalsIgnoreCase(zoneType);
    }

    public boolean isReceiving() {
        return "RECEIVING".equalsIgnoreCase(zoneType);
    }

    public boolean isAllocatable() {
        return active && !isQuarantine() && !isReceiving();
    }
}
