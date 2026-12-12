package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "agri_orders")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Order {

    /** Các trạng thái admin có thể chuyển tới (không lưu DB, chỉ trả về trong JSON). */
    @Transient
    public java.util.List<String> getAllowedNextStatuses() {
        return OrderStatusRules.nextStatuses(status).stream().filter(next -> !"SHIPPING".equals(next)).toList();
    }

    @Transient
    public LocalDateTime getPaymentExpiresAt() {
        return "PENDING_PAYMENT".equals(OrderStatusRules.normalize(status))
                ? OrderStatusRules.paymentExpiresAt(createdAt)
                : null;
    }

    @Transient
    public boolean isPaymentExpired() {
        return OrderStatusRules.isPaymentHoldExpired(
                status, createdAt, paidAt, paymentRef, LocalDateTime.now());
    }


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 64)
    private String orderCode;

    @Column(length = 255)
    private String userEmail;

    /**
     * Additive ownership fields used by the Distributor queue. Legacy
     * Shipment.orderCodes remains intact for existing clients and records.
     */
    @Column(length = 254)
    private String distributorEmail;

    @Column(length = 64)
    private String shipmentCode;

    @Column(nullable = false, length = 128)
    private String receiverName;

    @Column(nullable = false, length = 32)
    private String receiverPhone;

    @Column(nullable = false, length = 255)
    private String receiverAddress;

    @Column(length = 64)
    private String deliverySlot;

    @Column(length = 255)
    private String deliveryNote;

    @Column(length = 64)
    private String driverName;

    @Column(length = 32)
    private String driverPhone;

    @Column(columnDefinition = "TEXT")
    private String deliveryProofPhotoUrl;

    @Builder.Default
    @Column(length = 32)
    private String status = "CONFIRMED";

    @Column(length = 32)
    private String paymentMethod;

    @Column(length = 64)
    private String voucherUsed;

    @Column(length = 255)
    private String cancelReason;

    private LocalDateTime cancelledAt;

    @Column(length = 32)
    private String refundStatus;

    @Column(length = 255)
    private String refundReason;

    @Column(length = 64)
    private String refundSolution;

    private Long refundAmount;

    @Column(columnDefinition = "TEXT")
    private String refundPhotoUrl;

    private LocalDateTime refundRequestedAt;

    private LocalDateTime refundResolvedAt;

    @Column(columnDefinition = "TEXT")
    private String refundNote;

    @Builder.Default
    @Column(name = "admin_support_requested")
    private Boolean adminSupportRequested = false;

    @Column(name = "admin_support_requested_at")
    private LocalDateTime adminSupportRequestedAt;

    private LocalDateTime paidAt;

    @Column(length = 128)
    private String paymentRef;

    @Column(length = 128)
    private String paymentLinkId;

    private Long payosOrderCode;

    @Column(name = "payos_bin", length = 16)
    private String payosBin;

    @Column(name = "payos_account_number", length = 64)
    private String payosAccountNumber;

    @Column(name = "payos_account_name", length = 128)
    private String payosAccountName;

    @Builder.Default
    private Long subtotal = 0L;

    @Builder.Default
    private Long shippingFee = 0L;

    @Builder.Default
    private Long discount = 0L;

    @Builder.Default
    private Long total = 0L;

    @Builder.Default
    private Integer pointsAwarded = 0;

    @Column(length = 64)
    private String lotCode;

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    @Builder.Default
    private List<OrderItem> items = new ArrayList<>();
}
