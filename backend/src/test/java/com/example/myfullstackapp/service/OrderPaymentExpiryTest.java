package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class OrderPaymentExpiryTest {

    @Test
    void overdueUnreportedPendingOrderIsCancelledAndRestoresStock() {
        OrderRepository orders = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        StockReservationService stockReservations = mock(StockReservationService.class);
        FarmerWarehouseInventoryService warehouseInventory = mock(FarmerWarehouseInventoryService.class);

        OrderCancellationService service = new OrderCancellationService(
                orders, products, loyalty, stockReservations, warehouseInventory);

        LocalDateTime now = LocalDateTime.of(2026, 12, 9, 17, 30);
        Order overdue = Order.builder()
                .id(101L)
                .orderCode("AGRI-OVERDUE")
                .userEmail("khach@agri.vn")
                .status("PENDING_PAYMENT")
                .paymentMethod("PAYOS")
                .total(150_000L)
                .createdAt(now.minusMinutes(31))
                .items(List.of(OrderItem.builder().productId("prod-1").name("Cải Kale").qty("2").build()))
                .build();
        Product product = Product.builder().id("prod-1").name("Cải Kale").stockLeft(10).build();

        when(orders.findByOrderCodeForUpdate("AGRI-OVERDUE")).thenReturn(Optional.of(overdue));
        when(stockReservations.hasAnyReservation(101L)).thenReturn(false);
        when(products.findById("prod-1")).thenReturn(Optional.of(product));
        when(orders.save(any(Order.class))).thenAnswer(inv -> inv.getArgument(0));

        assertTrue(service.expireOverdueOrder("AGRI-OVERDUE", now));
        assertEquals("CANCELLED", overdue.getStatus());
        assertEquals(OrderCancellationService.EXPIRED_PAYMENT_CANCEL_REASON, overdue.getCancelReason());
        assertNotNull(overdue.getCancelledAt());
        assertEquals(12, product.getStockLeft());
        verify(stockReservations).releaseForClosedOrder(101L);
        verify(warehouseInventory).restoreToWarehouseOnOrderCancel("AGRI-OVERDUE");
    }

    @Test
    void bankOrderWaitingAdminApprovalAndFreshOrdersAreNotAutoCancelled() {
        OrderRepository orders = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        StockReservationService stockReservations = mock(StockReservationService.class);
        FarmerWarehouseInventoryService warehouseInventory = mock(FarmerWarehouseInventoryService.class);

        OrderCancellationService service = new OrderCancellationService(
                orders, products, loyalty, stockReservations, warehouseInventory);

        LocalDateTime now = LocalDateTime.of(2026, 12, 9, 17, 30);
        Order waitingAdmin = Order.builder()
                .id(102L)
                .orderCode("AGRI-BANK-ADMIN")
                .status("PENDING_PAYMENT")
                .paymentMethod("BANK")
                .paymentRef("PENDING_ADMIN_APPROVAL")
                .createdAt(now.minusHours(2))
                .build();
        Order fresh = Order.builder()
                .id(103L)
                .orderCode("AGRI-FRESH")
                .status("PENDING_PAYMENT")
                .paymentMethod("PAYOS")
                .createdAt(now.minusMinutes(29))
                .build();

        when(orders.findByOrderCodeForUpdate("AGRI-BANK-ADMIN")).thenReturn(Optional.of(waitingAdmin));
        when(orders.findByOrderCodeForUpdate("AGRI-FRESH")).thenReturn(Optional.of(fresh));

        assertFalse(service.expireOverdueOrder("AGRI-BANK-ADMIN", now));
        assertFalse(service.expireOverdueOrder("AGRI-FRESH", now));
        assertEquals("PENDING_PAYMENT", waitingAdmin.getStatus());
        assertEquals("PENDING_PAYMENT", fresh.getStatus());
        verifyNoInteractions(stockReservations, warehouseInventory, products);
    }

    @Test
    void schedulerCancelsOnlyExpiredCandidates() {
        OrderRepository orders = mock(OrderRepository.class);
        OrderCancellationService cancellationService = mock(OrderCancellationService.class);
        PendingPaymentExpiryScheduler scheduler = new PendingPaymentExpiryScheduler(orders, cancellationService);

        Order candidate = Order.builder().orderCode("AGRI-DUE1").build();
        when(orders.findExpiredPendingPayments(any(LocalDateTime.class))).thenReturn(List.of(candidate));
        when(cancellationService.expireOverdueOrder(eq("AGRI-DUE1"), any(LocalDateTime.class))).thenReturn(true);

        scheduler.cancelExpiredQrOrders();

        verify(cancellationService).expireOverdueOrder(eq("AGRI-DUE1"), any(LocalDateTime.class));
    }
}
