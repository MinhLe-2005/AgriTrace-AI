package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderStatusRules;
import com.example.myfullstackapp.repository.OrderRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;

/** Automatically cancels PENDING_PAYMENT orders past the 30-minute QR hold window. */
@Component
@RequiredArgsConstructor
@Slf4j
@ConditionalOnProperty(
        prefix = "app.payment-expiry",
        name = "enabled",
        havingValue = "true",
        matchIfMissing = true)
public class PendingPaymentExpiryScheduler {

    private final OrderRepository orderRepository;
    private final OrderCancellationService orderCancellationService;

    @Scheduled(
            fixedDelayString = "${app.payment-expiry.scan-delay-ms:60000}",
            initialDelayString = "${app.payment-expiry.initial-delay-ms:30000}")
    public void cancelExpiredQrOrders() {
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime cutoff = now.minusMinutes(OrderStatusRules.PAYMENT_HOLD_MINUTES);
        List<Order> candidates = orderRepository.findExpiredPendingPayments(cutoff);
        int cancelled = 0;
        for (Order candidate : candidates) {
            try {
                if (orderCancellationService.expireOverdueOrder(candidate.getOrderCode(), now)) {
                    cancelled++;
                }
            } catch (Exception e) {
                log.warn("Failed to auto-cancel overdue pending order #{}: {}",
                        candidate.getOrderCode(), e.getMessage());
            }
        }
        if (cancelled > 0) {
            log.info("Auto-cancelled {} overdue PENDING_PAYMENT orders past {}m hold window",
                    cancelled, OrderStatusRules.PAYMENT_HOLD_MINUTES);
        }
    }
}
