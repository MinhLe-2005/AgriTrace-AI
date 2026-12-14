package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.ReceiveShipmentItemsRequest;
import com.example.myfullstackapp.dto.distributor.ShipmentResponse;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class DistributorShipmentReceiveItemsAndQrTest {

    private ShipmentRepository shipments;
    private ShipmentTrackingEventRepository trackingEvents;
    private ShipmentReceiptRepository receipts;
    private OrderRepository orders;
    private ShipmentItemRepository shipmentItems;
    private OrderItemRepository orderItems;
    private DistributorQrCodeRepository qrCodes;
    private DistributorQrService qrService;
    private DistributorShipmentService shipmentService;

    @BeforeEach
    void setUp() {
        shipments = mock(ShipmentRepository.class);
        trackingEvents = mock(ShipmentTrackingEventRepository.class);
        receipts = mock(ShipmentReceiptRepository.class);
        orders = mock(OrderRepository.class);
        shipmentItems = mock(ShipmentItemRepository.class);
        orderItems = mock(OrderItemRepository.class);
        qrCodes = mock(DistributorQrCodeRepository.class);

        shipmentService = new DistributorShipmentService(
                shipments, trackingEvents, mock(DistributorShipmentChatService.class), receipts, orders, mock(HarvestLotRepository.class),
                mock(ApplicationEventPublisher.class), mock(DistributorNotificationService.class),
                mock(WarehouseOrderQuery.class), mock(WarehouseDocumentRepository.class),
                mock(WarehouseRepository.class), mock(WarehouseLotQuery.class), mock(StockMovementRepository.class));
        qrService = new DistributorQrService(qrCodes, mock(HarvestLotRepository.class), shipmentService);
        ReflectionTestUtils.setField(qrService, "shipmentItemRepository", shipmentItems);
        ReflectionTestUtils.setField(shipmentService, "shipmentItemRepository", shipmentItems);
        ReflectionTestUtils.setField(shipmentService, "orderItemRepository", orderItems);
        ReflectionTestUtils.setField(shipmentService, "distributorQrService", qrService);

        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(any())).thenReturn(List.of());
        when(receipts.findByShipmentId(any())).thenReturn(Optional.empty());
        when(qrCodes.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(shipmentItems.save(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void task10_rejectsMismatchedQrAndUnauthorizedDistributor() {
        Shipment sA = Shipment.builder().id(1L).shipmentCode("SHIP-A").distributorEmail("distA@example.com").status("IN_TRANSIT").build();
        ShipmentItem si1 = ShipmentItem.builder().id(1001L).shipment(sA).productId("1").lotCode("LOT-1").plannedQuantity(new BigDecimal("10")).unit("kg").build();

        DistributorQrCode qrOtherLot = DistributorQrCode.builder()
                .code("QR-LOT-OTHER").batchCode("LOT-2").shipmentCode("SHIP-A").shipmentItemId(1001L)
                .generatedBy("distA@example.com").active(true).build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-A")).thenReturn(Optional.of(sA));
        when(qrCodes.findByCode("QR-LOT-OTHER")).thenReturn(Optional.of(qrOtherLot));

        assertThrows(ConflictException.class,
                () -> qrService.validateAndConsumeForShipmentItem("QR-LOT-OTHER", si1, "distA@example.com", false));

        DistributorQrCode qrValid = DistributorQrCode.builder()
                .code("QR-LOT-1").batchCode("LOT-1").shipmentCode("SHIP-A").shipmentItemId(1001L)
                .generatedBy("distA@example.com").active(true).build();
        when(qrCodes.findByCode("QR-LOT-1")).thenReturn(Optional.of(qrValid));
        assertThrows(AccessDeniedException.class,
                () -> qrService.validateAndConsumeForShipmentItem("QR-LOT-1", si1, "distB@example.com", false));
    }

    @Test
    void task11_and_task12_receiveThreeItemsWithDifferentOutcomesAndIdempotentRetry() {
        Order order = Order.builder().id(10L).orderCode("ORD-10").status("SHIPPING").paymentMethod("COD").build();
        OrderItem oi1 = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("8 kg").price(10000L).build();
        OrderItem oi2 = OrderItem.builder().id(102L).order(order).productId("2").name("Cà chua").qty("5 kg").price(10000L).build();
        OrderItem oi3 = OrderItem.builder().id(103L).order(order).productId("3").name("Dâu tây").qty("4 kg").price(10000L).build();
        order.setItems(List.of(oi1, oi2, oi3));

        Shipment sA = Shipment.builder().id(1L).shipmentCode("SHIP-3ITEMS").orderCodes("ORD-10")
                .distributorEmail("distA@example.com").status("IN_TRANSIT").build();
        ShipmentItem si1 = ShipmentItem.builder().id(1001L).shipment(sA).orderItem(oi1).productId("1").lotCode("LOT-1").qrCode("QR-1")
                .plannedQuantity(new BigDecimal("8.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();
        ShipmentItem si2 = ShipmentItem.builder().id(1002L).shipment(sA).orderItem(oi2).productId("2").lotCode("LOT-2").qrCode("QR-2")
                .plannedQuantity(new BigDecimal("5.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();
        ShipmentItem si3 = ShipmentItem.builder().id(1003L).shipment(sA).orderItem(oi3).productId("3").lotCode("LOT-3").qrCode("QR-3")
                .plannedQuantity(new BigDecimal("4.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();

        when(shipments.findByCodeForUpdate("SHIP-3ITEMS")).thenReturn(Optional.of(sA));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-3ITEMS")).thenReturn(Optional.of(sA));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-10"))).thenReturn(List.of(order));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(1L)).thenReturn(List.of(si1, si2, si3));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(101L)).thenReturn(List.of(si1));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(102L)).thenReturn(List.of(si2));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(103L)).thenReturn(List.of(si3));
        when(shipmentItems.findWithShipmentAndOrderItemByOrderId(10L)).thenReturn(List.of(si1, si2, si3));

        for (int i = 1; i <= 3; i++) {
            DistributorQrCode qr = DistributorQrCode.builder()
                    .code("QR-" + i).batchCode("LOT-" + i).shipmentCode("SHIP-3ITEMS").shipmentItemId(1000L + i)
                    .generatedBy("distA@example.com").active(true).build();
            when(qrCodes.findByCode("QR-" + i)).thenReturn(Optional.of(qr));
        }

        // DAMAGED without proof photo -> rejected
        var badReq = new ReceiveShipmentItemsRequest("Nguyễn Văn B", "0900000000", null, "Kiểm đếm", null,
                List.of(
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(1001L, "QR-1", new BigDecimal("8.000"), BigDecimal.ZERO, "DELIVERED", null, null),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(1002L, "QR-2", new BigDecimal("4.000"), BigDecimal.ZERO, "PARTIAL", "Thiếu 1kg", null),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(1003L, "QR-3", new BigDecimal("2.000"), new BigDecimal("2.000"), "DAMAGED", "Dập nát", null)
                ));
        assertThrows(IllegalArgumentException.class,
                () -> shipmentService.receiveItems("SHIP-3ITEMS", badReq, "distA@example.com", false));

        // Valid request with 3 different item outcomes
        var validReq = new ReceiveShipmentItemsRequest("Nguyễn Văn B", "0900000000", null, "Kiểm đếm", null,
                List.of(
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(1001L, "QR-1", new BigDecimal("8.000"), BigDecimal.ZERO, "DELIVERED", null, null),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(1002L, "QR-2", new BigDecimal("4.000"), BigDecimal.ZERO, "PARTIAL", "Thiếu 1kg", null),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(1003L, "QR-3", new BigDecimal("2.000"), new BigDecimal("2.000"), "DAMAGED", "Dập nát", "https://example.com/proof.jpg")
                ));
        ShipmentResponse resp = shipmentService.receiveItems("SHIP-3ITEMS", validReq, "distA@example.com", false);

        assertEquals("RECEIVED", resp.status());
        assertEquals(ShipmentItemStatus.DELIVERED, si1.getItemStatus());
        assertEquals(ShipmentItemStatus.PARTIAL, si2.getItemStatus());
        assertEquals(ShipmentItemStatus.DAMAGED, si3.getItemStatus());
        assertEquals("PARTIAL", order.getStatus());
        assertEquals("QR-1", si1.getScannedQrCode());

        // Idempotent retry succeeds without duplicating receipt
        ShipmentResponse retryResp = shipmentService.receiveItems("SHIP-3ITEMS", validReq, "distA@example.com", false);
        assertEquals("RECEIVED", retryResp.status());
        verify(receipts, times(1)).save(any());
        // IN_TRANSIT -> DELIVERED -> RECEIVED records DELIVERED event before RECEIVED
        verify(trackingEvents, atLeast(2)).save(any());
    }

    @Test
    void task10_and_task11_rejectsExpiredInactiveReusedQrAndInvalidPayloads() {
        Shipment sA = Shipment.builder().id(1L).shipmentCode("SHIP-ERR").orderCodes("ORD-11")
                .distributorEmail("distA@example.com").status("DELIVERED").build();
        ShipmentItem si1 = ShipmentItem.builder().id(2001L).shipment(sA).productId("1").lotCode("LOT-1").qrCode("QR-1")
                .plannedQuantity(new BigDecimal("10.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();
        ShipmentItem si2 = ShipmentItem.builder().id(2002L).shipment(sA).productId("1").lotCode("LOT-1").qrCode("QR-SHARED")
                .plannedQuantity(new BigDecimal("5.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();

        when(shipments.findByShipmentCodeIgnoreCase("SHIP-ERR")).thenReturn(Optional.of(sA));
        when(shipments.findByCodeForUpdate("SHIP-ERR")).thenReturn(Optional.of(sA));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(1L)).thenReturn(List.of(si1, si2));

        // Inactive QR
        when(qrCodes.findByCode("QR-INACTIVE")).thenReturn(Optional.of(DistributorQrCode.builder()
                .code("QR-INACTIVE").batchCode("LOT-1").shipmentCode("SHIP-ERR").shipmentItemId(2001L)
                .generatedBy("distA@example.com").active(false).build()));
        assertThrows(ConflictException.class,
                () -> qrService.validateAndConsumeForShipmentItem("QR-INACTIVE", si1, "distA@example.com", false));

        // Expired QR
        when(qrCodes.findByCode("QR-EXPIRED")).thenReturn(Optional.of(DistributorQrCode.builder()
                .code("QR-EXPIRED").batchCode("LOT-1").shipmentCode("SHIP-ERR").shipmentItemId(2001L)
                .generatedBy("distA@example.com").active(true).expiresAt(Instant.now().minusSeconds(60)).build()));
        assertThrows(ConflictException.class,
                () -> qrService.validateAndConsumeForShipmentItem("QR-EXPIRED", si1, "distA@example.com", false));

        // QR already used on another item (generic/non-shipment-shared)
        when(qrCodes.findByCode("QR-USED")).thenReturn(Optional.of(DistributorQrCode.builder()
                .code("QR-USED").batchCode("LOT-1").generatedBy("distA@example.com").active(true)
                .usedAt(Instant.now().minusSeconds(30)).usedByShipmentItemId(9999L).build()));
        assertThrows(ConflictException.class,
                () -> qrService.validateAndConsumeForShipmentItem("QR-USED", si1, "distA@example.com", false));

        // Shared shipment-level QR works for two items of the same lot in the same shipment
        DistributorQrCode sharedQr = DistributorQrCode.builder()
                .code("QR-SHARED").batchCode("LOT-1").shipmentCode("SHIP-ERR").shipmentItemId(null)
                .generatedBy("distA@example.com").active(true).build();
        when(qrCodes.findByCode("QR-SHARED")).thenReturn(Optional.of(sharedQr));
        qrService.validateAndConsumeForShipmentItem("QR-SHARED", si1, "distA@example.com", false);
        qrService.validateAndConsumeForShipmentItem("QR-SHARED", si2, "distA@example.com", false);

        // Missing item in payload
        var missingReq = new ReceiveShipmentItemsRequest("Nguyễn Văn B", "0900000000", null, "Kiểm đếm", null,
                List.of(new ReceiveShipmentItemsRequest.ReceiveItemLine(2001L, "QR-SHARED", new BigDecimal("10.000"), BigDecimal.ZERO, "DELIVERED", null, null)));
        assertThrows(ConflictException.class,
                () -> shipmentService.receiveItems("SHIP-ERR", missingReq, "distA@example.com", false));

        // Duplicate shipmentItemId
        var dupReq = new ReceiveShipmentItemsRequest("Nguyễn Văn B", "0900000000", null, "Kiểm đếm", null,
                List.of(
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(2001L, "QR-SHARED", new BigDecimal("10.000"), BigDecimal.ZERO, "DELIVERED", null, null),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(2001L, "QR-SHARED", new BigDecimal("5.000"), BigDecimal.ZERO, "DELIVERED", null, null)
                ));
        assertThrows(IllegalArgumentException.class,
                () -> shipmentService.receiveItems("SHIP-ERR", dupReq, "distA@example.com", false));

        // Received + damaged > planned
        var overReq = new ReceiveShipmentItemsRequest("Nguyễn Văn B", "0900000000", null, "Kiểm đếm", null,
                List.of(
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(2001L, "QR-SHARED", new BigDecimal("8.000"), new BigDecimal("3.000"), "DAMAGED", "Hỏng", "https://example.com/p.jpg"),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(2002L, "QR-SHARED", new BigDecimal("5.000"), BigDecimal.ZERO, "DELIVERED", null, null)
                ));
        assertThrows(IllegalArgumentException.class,
                () -> shipmentService.receiveItems("SHIP-ERR", overReq, "distA@example.com", false));

        // Unknown itemStatus
        var badStatusReq = new ReceiveShipmentItemsRequest("Nguyễn Văn B", "0900000000", null, "Kiểm đếm", null,
                List.of(
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(2001L, "QR-SHARED", new BigDecimal("10.000"), BigDecimal.ZERO, "FOO", null, null),
                        new ReceiveShipmentItemsRequest.ReceiveItemLine(2002L, "QR-SHARED", new BigDecimal("5.000"), BigDecimal.ZERO, "DELIVERED", null, null)
                ));
        assertThrows(IllegalArgumentException.class,
                () -> shipmentService.receiveItems("SHIP-ERR", badStatusReq, "distA@example.com", false));
    }
}

