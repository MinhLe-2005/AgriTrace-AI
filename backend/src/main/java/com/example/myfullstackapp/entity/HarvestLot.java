package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "agri_harvest_lots")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class HarvestLot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 64)
    private String code;

    @Column(nullable = false, length = 255)
    private String product;

    @Column(length = 64)
    private String productId;

    @Column(length = 64)
    private String plantingDate;

    @Column(nullable = false, length = 64)
    private String harvestDate;

    @Column(nullable = false, length = 64)
    private String expiryDate;

    @Column(nullable = false, length = 32)
    private String qty;

    @Column(name = "remaining_qty")
    private Double remainingQty;

    @Column(length = 32)
    @Builder.Default
    private String unit = "kg";

    @Column(nullable = false, length = 64)
    @Builder.Default
    private String status = "Chờ duyệt xuất kho";

    @Column(length = 32)
    @Builder.Default
    private String statusColor = "#f97316";

    @Column(length = 64)
    @Builder.Default
    private String cert = "VietGAP";

    @Column(length = 255)
    private String cultivation;

    @Column(length = 255)
    @Builder.Default
    private String farmName = "Nông Trại Xanh Đà Lạt (Mã: NT-DL-01)";

    @Column(name = "farm_code", length = 64)
    private String farmCode;

    @Column(name = "owner_id", length = 64)
    private String ownerId;

    @Column(length = 255)
    private String transportDestination;

    @Column(name = "target_warehouse_id")
    private UUID targetWarehouseId;

    @Column(name = "received_good_kg")
    private Double receivedGoodKg;

    @Column(name = "damaged_kg")
    private Double damagedKg;

    @Column(name = "defect_note", length = 500)
    private String defectNote;

    @Column(name = "defect_evidence_url", length = 500)
    private String defectEvidenceUrl;

    @Column(name = "defect_ack_status", length = 32)
    private String defectAckStatus; // PENDING, CONFIRMED, DISPUTED, RESOLVED

    @Column(name = "defect_ack_note", length = 500)
    private String defectAckNote;

    @Column(name = "defect_ack_at")
    private LocalDateTime defectAckAt;

    @Column(name = "defect_resolution_note", length = 500)
    private String defectResolutionNote;

    @Column(name = "defect_resolved_by", length = 120)
    private String defectResolvedBy;

    @Column(name = "defect_resolved_at")
    private LocalDateTime defectResolvedAt;

    @Column(length = 64)
    @Builder.Default
    private String transportStatus = "Chưa vận chuyển";

    @Column(nullable = false)
    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
