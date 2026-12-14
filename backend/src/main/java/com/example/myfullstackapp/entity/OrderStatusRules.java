package com.example.myfullstackapp.entity;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Nguồn duy nhất cho các bước chuyển trạng thái đơn hàng hợp lệ.
 * Frontend đọc danh sách này qua {@link Order#getAllowedNextStatuses()} thay vì tự sao chép.
 */
public final class OrderStatusRules {
    public static final long PAYMENT_HOLD_MINUTES = 30L;
    public static final long PAYMENT_HOLD_SECONDS = PAYMENT_HOLD_MINUTES * 60L;

    public static final Set<String> KNOWN_STATUSES = Set.of(
            "PENDING_PAYMENT", "PAID", "CONFIRMED", "SHIPPING", "PARTIAL", "DELIVERED", "CANCELLED", "REFUNDED");

    private static final Map<String, List<String>> TRANSITIONS = Map.of(
            "PENDING_PAYMENT", List.of("PAID", "CONFIRMED", "CANCELLED"),
            "PAID", List.of("CONFIRMED", "SHIPPING", "CANCELLED", "REFUNDED"),
            "CONFIRMED", List.of("PAID", "SHIPPING", "CANCELLED"),
            "SHIPPING", List.of("PARTIAL", "DELIVERED"),
            "PARTIAL", List.of("SHIPPING", "DELIVERED", "REFUNDED"),
            "DELIVERED", List.of("REFUNDED"),
            "CANCELLED", List.of(),
            "REFUNDED", List.of()
    );

    /** Trạng thái cũ/lạ (dữ liệu trước đây) vẫn cho phép xác nhận hoặc hủy để không bị kẹt. */
    private static final List<String> LEGACY_FALLBACK = List.of("CONFIRMED", "CANCELLED");

    private OrderStatusRules() {
    }

    public static String normalize(String status) {
        return status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
    }

    public static List<String> nextStatuses(String current) {
        return TRANSITIONS.getOrDefault(normalize(current), LEGACY_FALLBACK);
    }

    public static boolean canTransition(String current, String next) {
        return nextStatuses(current).contains(normalize(next));
    }

    public static LocalDateTime paymentExpiresAt(LocalDateTime createdAt) {
        return createdAt == null ? null : createdAt.plusMinutes(PAYMENT_HOLD_MINUTES);
    }

    public static boolean isPaymentHoldExempt(String paymentRef) {
        if (paymentRef == null || paymentRef.isBlank()) {
            return false;
        }
        return paymentRef.trim().toUpperCase(Locale.ROOT).contains("PENDING_ADMIN_APPROVAL");
    }

    public static boolean isPaymentHoldExpired(
            String status,
            LocalDateTime createdAt,
            LocalDateTime paidAt,
            String paymentRef,
            LocalDateTime now
    ) {
        if (!"PENDING_PAYMENT".equals(normalize(status))) {
            return false;
        }
        if (paidAt != null || isPaymentHoldExempt(paymentRef) || createdAt == null || now == null) {
            return false;
        }
        LocalDateTime expiresAt = paymentExpiresAt(createdAt);
        return expiresAt != null && !now.isBefore(expiresAt);
    }
}
