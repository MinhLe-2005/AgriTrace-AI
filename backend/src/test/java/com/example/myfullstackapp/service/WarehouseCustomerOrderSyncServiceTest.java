package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderMessage;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseDocument;
import com.example.myfullstackapp.repository.OrderMessageRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.WarehouseDocumentRepository;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

class WarehouseCustomerOrderSyncServiceTest {

    @Test
    void handoverUpdatesCustomerOrderToShippingLogsMessageAndSendsEmail() {
        StockReservationRepository reservations = mock(StockReservationRepository.class);
        OrderRepository orders = mock(OrderRepository.class);
        WarehouseDocumentRepository docs = mock(WarehouseDocumentRepository.class);
        OrderCancellationService cancellation = mock(OrderCancellationService.class);
        InventoryService inventory = mock(InventoryService.class);
        OrderMessageRepository messages = mock(OrderMessageRepository.class);
        EmailService email = mock(EmailService.class);

        UUID whId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        StockReservation res = new StockReservation();
        res.setId(resId);
        res.setWarehouseId(whId);
        res.setOrderId(99L);
        res.setStatus(StockReservation.Status.CONSUMED);

        Order order =
                Order.builder()
                        .id(99L)
                        .orderCode("ORD-TEST-01")
                        .userEmail("khachhang@gmail.com")
                        .receiverName("Nguyễn Văn Khách")
                        .receiverPhone("0901234567")
                        .receiverAddress("Đà Nẵng")
                        .status("CONFIRMED")
                        .build();

        when(reservations.findByIdAndWarehouseId(resId, whId)).thenReturn(Optional.of(res));
        when(orders.findById(99L)).thenReturn(Optional.of(order));
        when(orders.save(any())).thenAnswer(inv -> inv.getArgument(0));

        var service =
                new WarehouseCustomerOrderSyncService(
                        reservations, orders, docs, cancellation, inventory);
        service.setEmailDependencies(email, messages, "");
        service.setAsyncEmail(false);

        service.onWarehouseOutboundHandedOver(
                whId,
                "Kho Lạnh Miền Trung - Đà Nẵng",
                resId,
                "BB-ORD-TEST-01",
                "SHP-DN-001",
                List.of("DN-DEMO-200"),
                "warehouse@sportvenue.com");

        assertEquals("SHIPPING", order.getStatus());
        assertEquals("SHP-DN-001", order.getShipmentCode());
        assertEquals("DN-DEMO-200", order.getLotCode());
        verify(messages).save(any(OrderMessage.class));
        verify(email)
                .sendCustomerOrderWarehouseDecisionEmail(
                        eq("khachhang@gmail.com"),
                        eq("Nguyễn Văn Khách"),
                        eq("ORD-TEST-01"),
                        eq("Kho Lạnh Miền Trung - Đà Nẵng"),
                        eq(true),
                        contains("BB-ORD-TEST-01"),
                        eq("SHP-DN-001"),
                        eq("BB-ORD-TEST-01"),
                        eq(false));
    }

    @Test
    void rejectOrderFromWarehouseCancelsRealOrderDraftsAndNotifiesCustomer() {
        StockReservationRepository reservations = mock(StockReservationRepository.class);
        OrderRepository orders = mock(OrderRepository.class);
        WarehouseDocumentRepository docs = mock(WarehouseDocumentRepository.class);
        OrderCancellationService cancellation = mock(OrderCancellationService.class);
        InventoryService inventory = mock(InventoryService.class);
        OrderMessageRepository messages = mock(OrderMessageRepository.class);
        EmailService email = mock(EmailService.class);

        UUID whId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A1").build();
        StockReservation res = new StockReservation();
        res.setId(resId);
        res.setWarehouseId(whId);
        res.setOrderId(100L);
        res.setStatus(StockReservation.Status.ACTIVE);

        Order order =
                Order.builder()
                        .id(100L)
                        .orderCode("ORD-CANCEL-02")
                        .userEmail("khach.paid@gmail.com")
                        .receiverName("Trần Thị Lan")
                        .receiverPhone("0908889999")
                        .receiverAddress("TP.HCM")
                        .status("PAID")
                        .build();

        WarehouseDocument draft = new WarehouseDocument();
        draft.setStatus(WarehouseDocument.Status.DRAFT);

        when(inventory.requireWarehouse(whId)).thenReturn(wh);
        when(reservations.findByIdAndWarehouseId(resId, whId)).thenReturn(Optional.of(res));
        when(orders.findById(100L)).thenReturn(Optional.of(order));
        when(docs.findByReservationIdAndStatus(resId, WarehouseDocument.Status.DRAFT))
                .thenReturn(List.of(draft));
        doAnswer(
                        inv -> {
                            Order target = inv.getArgument(0);
                            String reason = inv.getArgument(1);
                            target.setStatus("CANCELLED");
                            target.setCancelReason(reason);
                            return null;
                        })
                .when(cancellation)
                .applyCancellation(any(), anyString());
        when(orders.save(any())).thenAnswer(inv -> inv.getArgument(0));

        var service =
                new WarehouseCustomerOrderSyncService(
                        reservations, orders, docs, cancellation, inventory);
        service.setEmailDependencies(email, messages, "");
        service.setAsyncEmail(false);

        var result =
                service.rejectOrderFromWarehouse(
                        whId, resId, "Lô rau bị cách ly KCS, không đủ hàng đạt chuẩn", "warehouse@sportvenue.com");

        assertEquals("CANCELLED", result.orderStatus());
        assertEquals("ORD-CANCEL-02", result.orderCode());
        assertTrue(result.cancelReason().contains("Kho A1"));
        assertEquals(WarehouseDocument.Status.CANCELLED, draft.getStatus());
        verify(cancellation).applyCancellation(eq(order), contains("không đủ hàng đạt chuẩn"));
        verify(messages).save(any(OrderMessage.class));
        verify(email)
                .sendCustomerOrderWarehouseDecisionEmail(
                        eq("khach.paid@gmail.com"),
                        eq("Trần Thị Lan"),
                        eq("ORD-CANCEL-02"),
                        eq("Kho A1"),
                        eq(false),
                        contains("không đủ hàng đạt chuẩn"),
                        isNull(),
                        isNull(),
                        eq(true));
    }
}
