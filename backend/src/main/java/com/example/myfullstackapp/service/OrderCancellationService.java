package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.OrderStatusRules;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;

/** Shared order cancellation & overdue PENDING_PAYMENT expiry handler. */
@Service
@RequiredArgsConstructor
@Slf4j
public class OrderCancellationService {

    public static final String EXPIRED_PAYMENT_CANCEL_REASON =
            "Tự động hủy đơn do quá hạn thanh toán QR 30 phút";

    private final OrderRepository orderRepository;
    private final ProductRepository productRepository;
    private final LoyaltyService loyaltyService;
    private final StockReservationService stockReservations;
    private final FarmerWarehouseInventoryService warehouseInventoryService;

    /** Cancel order, release FEFO warehouse reservations, restore farm stock, and revoke points if awarded. */
    @Transactional
    public void applyCancellation(Order order, String reason) {
        String prevStatus = order.getStatus() != null ? order.getStatus().toUpperCase() : "";
        boolean wasPaid = "PAID".equals(prevStatus) || order.getPaidAt() != null;
        order.setStatus("CANCELLED");
        order.setCancelledAt(LocalDateTime.now());
        order.setCancelReason(reason);

        java.util.Set<String> reservedKeys = stockReservations.reservedProductKeys(order.getId());
        boolean hadWarehouseReservation = !reservedKeys.isEmpty() || stockReservations.hasAnyReservation(order.getId());
        stockReservations.releaseForClosedOrder(order.getId());
        if (wasPaid && (order.getPaymentRef() == null || !order.getPaymentRef().startsWith("REFUND-"))) {
            order.setPaymentRef("REFUND-VIETQR-" + order.getOrderCode());
        }
        warehouseInventoryService.restoreToWarehouseOnOrderCancel(order.getOrderCode());
        if (order.getItems() != null) {
            order.getItems().stream()
                    .filter(item -> isFarmOnlyOrderItem(item, reservedKeys, hadWarehouseReservation))
                    .sorted(Comparator.comparing(OrderItem::getName, Comparator.nullsLast(String::compareTo)))
                    .forEach(item -> restoreProductStock(item.getProductId(), item.getName(), item.getQty()));
        }
        try {
            loyaltyService.revokeOrderPoints(order.getUserEmail(), order.getOrderCode(),
                    order.getTotal() != null ? order.getTotal() : 0L);
        } catch (Exception e) {
            log.warn("Non-fatal error revoking points for cancelled order #{}: {}",
                    order.getOrderCode(), e.getMessage());
        }
    }

    /** Re-lock the candidate inside its own transaction before auto-cancelling an expired QR order. */
    @Transactional
    public boolean expireOverdueOrder(String orderCode) {
        return expireOverdueOrder(orderCode, LocalDateTime.now());
    }

    @Transactional
    public boolean expireOverdueOrder(String orderCode, LocalDateTime now) {
        if (orderCode == null || orderCode.isBlank()) {
            return false;
        }
        Order locked = orderRepository.findByOrderCodeForUpdate(orderCode.trim().toUpperCase()).orElse(null);
        if (locked == null) {
            return false;
        }
        if (!OrderStatusRules.isPaymentHoldExpired(
                locked.getStatus(),
                locked.getCreatedAt(),
                locked.getPaidAt(),
                locked.getPaymentRef(),
                now
        )) {
            return false;
        }
        applyCancellation(locked, EXPIRED_PAYMENT_CANCEL_REASON);
        orderRepository.save(locked);
        return true;
    }

    private boolean isFarmOnlyOrderItem(OrderItem item, java.util.Set<String> reservedKeys, boolean hadWarehouseReservation) {
        if (item == null) return false;
        if (item.getProductId() == null || item.getProductId().isBlank()) return true;
        if (!hadWarehouseReservation) return true;
        if (reservedKeys == null || reservedKeys.isEmpty()) return false;
        String skuKey = "SKU:" + item.getProductId().trim();
        if (reservedKeys.contains(skuKey)) return false;
        if (item.getLegacyStockName() != null && reservedKeys.contains(item.getLegacyStockName())) return false;
        if (item.getName() != null && reservedKeys.contains(item.getName())) return false;
        return true;
    }

    public static int parseQuantity(String qtyStr) {
        if (qtyStr == null || qtyStr.isBlank()) return 1;
        try {
            String firstToken = qtyStr.trim().split("\\s+")[0];
            return Math.max(1, Integer.parseInt(firstToken.replaceAll("[^0-9]", "")));
        } catch (Exception e) {
            return 1;
        }
    }

    private void restoreProductStock(String productId, String productName, String qtyStr) {
        if (productId == null && productName == null) return;
        try {
            int qty = parseQuantity(qtyStr);
            if (productId != null && !productId.isBlank()) {
                Product p = productRepository.findById(productId.trim()).orElse(null);
                if (p != null && p.getStockLeft() != null) {
                    p.setStockLeft(p.getStockLeft() + qty);
                    productRepository.save(p);
                    return;
                }
            }
            if (productName == null) return;
            List<Product> products = productRepository.findAll();
            for (Product p : products) {
                if (productName.equalsIgnoreCase(p.getName()) && p.getStockLeft() != null) {
                    p.setStockLeft(p.getStockLeft() + qty);
                    productRepository.save(p);
                    break;
                }
            }
        } catch (Exception e) {
            log.warn("Could not restore stock for {}: {}", productName, e.getMessage());
        }
    }
}
