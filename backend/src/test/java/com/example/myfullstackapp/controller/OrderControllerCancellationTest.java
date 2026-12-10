package com.example.myfullstackapp.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import org.springframework.security.access.AccessDeniedException;

import com.example.myfullstackapp.dto.order.CancelOrderRequest;
import com.example.myfullstackapp.dto.order.UpdateOrderStatusRequest;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.WarehouseOrderQuery;
import com.example.myfullstackapp.service.FarmerWarehouseInventoryService;
import com.example.myfullstackapp.service.FefoAllocationService;
import com.example.myfullstackapp.service.InventoryService;
import com.example.myfullstackapp.service.LoyaltyService;
import com.example.myfullstackapp.service.StockReservationService;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

class OrderControllerCancellationTest {
    @Test
    void cancellingOrderReleasesActiveWarehouseReservations() {
        OrderRepository orders = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        StockReservationRepository reservations = mock(StockReservationRepository.class);

        var farmer = mock(FarmerWarehouseInventoryService.class);
        var service = new StockReservationService(mock(InventoryService.class), new FefoAllocationService(),
                reservations, mock(WarehouseOrderQuery.class), mock(StockBalanceRepository.class),
                farmer, mock(ApplicationEventPublisher.class));
        OrderController controller = new OrderController(orders, products, loyalty, service, farmer);

        Order order =
                Order.builder()
                        .id(42L)
                        .orderCode("AGRI-TEST42")
                        .userEmail("khach@agri.vn")
                        .receiverPhone("0901234567")
                        .status("CONFIRMED")
                        .total(100_000L)
                        .build();

        StockReservation active = new StockReservation();
        active.setWarehouseId(UUID.randomUUID());
        active.setOrderId(42L);
        active.setExpiresAt(Instant.now().plusSeconds(600));
        active.setCreatedBy("staff");
        active.setStatus(StockReservation.Status.ACTIVE);

        StockReservation consumed = new StockReservation();
        consumed.setWarehouseId(UUID.randomUUID());
        consumed.setOrderId(42L);
        consumed.setExpiresAt(Instant.now().plusSeconds(600));
        consumed.setCreatedBy("staff");
        consumed.setStatus(StockReservation.Status.CONSUMED);

        when(orders.findByOrderCodeForUpdate("AGRI-TEST42")).thenReturn(Optional.of(order));
        when(orders.save(any(Order.class))).thenAnswer(inv -> inv.getArgument(0));
        when(reservations.findByOrderId(42L)).thenReturn(List.of(active, consumed));

        CancelOrderRequest cancelReq = new CancelOrderRequest();
        cancelReq.setReason("Đổi ý");
        cancelReq.setPhone("0901234567");
        var response = controller.cancelOrder("AGRI-TEST42", cancelReq, null);

        assertEquals("CANCELLED", response.data().getStatus());
        assertEquals(StockReservation.Status.RELEASED, active.getStatus());
        assertEquals(StockReservation.Status.CONSUMED, consumed.getStatus());
        verify(reservations).saveAllAndFlush(List.of(active));
        verify(farmer).syncHarvestLotsForReservations(List.of(active));
    }

    @Test
    void customerCannotSelfConfirmCodDeliveryOrPayment() {
        OrderRepository orders = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        StockReservationRepository reservations = mock(StockReservationRepository.class);

        var farmer = mock(FarmerWarehouseInventoryService.class);
        var service = new StockReservationService(mock(InventoryService.class), new FefoAllocationService(),
                reservations, mock(WarehouseOrderQuery.class), mock(StockBalanceRepository.class),
                farmer, mock(ApplicationEventPublisher.class));
        OrderController controller = new OrderController(orders, products, loyalty, service, farmer);

        Order codOrder = Order.builder()
                .id(77L)
                .orderCode("AGRI-COD77")
                .userEmail("khach@agri.vn")
                .receiverPhone("0901234567")
                .status("SHIPPING")
                .paymentMethod("COD")
                .total(180_000L)
                .pointsAwarded(18)
                .build();

        when(orders.findByOrderCodeForUpdate("AGRI-COD77")).thenReturn(Optional.of(codOrder));

        var customerAuth = new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                "khach@agri.vn",
                "n/a",
                List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_USER")));
        UpdateOrderStatusRequest req = new UpdateOrderStatusRequest();
        req.setStatus("DELIVERED");

        assertThrows(AccessDeniedException.class, () -> controller.updateStatus("AGRI-COD77", req, customerAuth));
        assertEquals("SHIPPING", codOrder.getStatus());
        assertNull(codOrder.getPaidAt());
        assertNull(codOrder.getPaymentRef());
        verifyNoInteractions(loyalty);
    }

    @Test
    void distributorCanConfirmDeliveredCodOrderSetsPaidAtCodRefAndAwardsPoints() {
        OrderRepository orders = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        StockReservationRepository reservations = mock(StockReservationRepository.class);

        var farmer = mock(FarmerWarehouseInventoryService.class);
        var service = new StockReservationService(mock(InventoryService.class), new FefoAllocationService(),
                reservations, mock(WarehouseOrderQuery.class), mock(StockBalanceRepository.class),
                farmer, mock(ApplicationEventPublisher.class));
        OrderController controller = new OrderController(orders, products, loyalty, service, farmer);

        Order codOrder = Order.builder()
                .id(78L)
                .orderCode("AGRI-COD78")
                .userEmail("khach@agri.vn")
                .receiverPhone("0901234567")
                .status("SHIPPING")
                .paymentMethod("COD")
                .total(180_000L)
                .pointsAwarded(18)
                .build();

        when(orders.findByOrderCodeForUpdate("AGRI-COD78")).thenReturn(Optional.of(codOrder));
        when(orders.save(any(Order.class))).thenAnswer(inv -> inv.getArgument(0));

        var distributorAuth = new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                "driver@agri.vn",
                "n/a",
                List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_DISTRIBUTOR")));
        UpdateOrderStatusRequest req = new UpdateOrderStatusRequest();
        req.setStatus("DELIVERED");

        var response = controller.updateStatus("AGRI-COD78", req, distributorAuth);

        assertEquals("DELIVERED", response.data().getStatus());
        assertNotNull(response.data().getPaidAt());
        assertEquals("COD-PAID-AGRI-COD78", response.data().getPaymentRef());
        verify(loyalty).awardOrderPoints("khach@agri.vn", 180_000L, "AGRI-COD78", 18);
    }

    @Test
    void customerCanConfirmPrepaidPayosOrderReceipt() {
        OrderRepository orders = mock(OrderRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        StockReservationRepository reservations = mock(StockReservationRepository.class);

        var farmer = mock(FarmerWarehouseInventoryService.class);
        var service = new StockReservationService(mock(InventoryService.class), new FefoAllocationService(),
                reservations, mock(WarehouseOrderQuery.class), mock(StockBalanceRepository.class),
                farmer, mock(ApplicationEventPublisher.class));
        OrderController controller = new OrderController(orders, products, loyalty, service, farmer);

        Order prepaidOrder = Order.builder()
                .id(79L)
                .orderCode("AGRI-PAY79")
                .userEmail("khach@agri.vn")
                .receiverPhone("0901234567")
                .status("SHIPPING")
                .paymentMethod("PAYOS")
                .payosOrderCode(790_000L)
                .paymentLinkId("link-79")
                .paymentRef("PAYOS-790000")
                .paidAt(java.time.LocalDateTime.now().minusHours(1))
                .total(220_000L)
                .pointsAwarded(22)
                .build();

        when(orders.findByOrderCodeForUpdate("AGRI-PAY79")).thenReturn(Optional.of(prepaidOrder));
        when(orders.save(any(Order.class))).thenAnswer(inv -> inv.getArgument(0));

        var customerAuth = new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                "khach@agri.vn",
                "n/a",
                List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_USER")));
        UpdateOrderStatusRequest req = new UpdateOrderStatusRequest();
        req.setStatus("DELIVERED");

        var response = controller.updateStatus("AGRI-PAY79", req, customerAuth);

        assertEquals("DELIVERED", response.data().getStatus());
        assertEquals("PAYOS-790000", response.data().getPaymentRef());
        verify(loyalty).awardOrderPoints("khach@agri.vn", 220_000L, "AGRI-PAY79", 22);
    }
}
