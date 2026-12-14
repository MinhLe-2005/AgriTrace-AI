package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotSummary;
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
import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class DistributorP6MandatoryTest {

    private ShipmentRepository shipments;
    private ShipmentTrackingEventRepository trackingEvents;
    private ShipmentReceiptRepository receipts;
    private OrderRepository orders;
    private DistributorNotificationService notifications;
    private WarehouseRepository warehouses;
    private WarehouseLotQuery warehouseLots;
    private ShipmentItemRepository shipmentItems;
    private OrderItemRepository orderItems;
    private StockReservationRepository stockReservations;
    private StockBalanceRepository stockBalances;
    private DistributorQrCodeRepository qrCodes;
    private DistributorShipmentChatService chatService;
    private DistributorQrService qrService;
    private DistributorShipmentService service;

    @BeforeEach
    void setUp() {
        shipments = mock(ShipmentRepository.class);
        trackingEvents = mock(ShipmentTrackingEventRepository.class);
        receipts = mock(ShipmentReceiptRepository.class);
        orders = mock(OrderRepository.class);
        notifications = mock(DistributorNotificationService.class);
        warehouses = mock(WarehouseRepository.class);
        warehouseLots = mock(WarehouseLotQuery.class);
        shipmentItems = mock(ShipmentItemRepository.class);
        orderItems = mock(OrderItemRepository.class);
        stockReservations = mock(StockReservationRepository.class);
        stockBalances = mock(StockBalanceRepository.class);
        qrCodes = mock(DistributorQrCodeRepository.class);
        chatService = mock(DistributorShipmentChatService.class);

        service = new DistributorShipmentService(
                shipments, trackingEvents, chatService, receipts, orders, mock(HarvestLotRepository.class),
                mock(ApplicationEventPublisher.class), notifications, mock(WarehouseOrderQuery.class),
                mock(WarehouseDocumentRepository.class), warehouses, warehouseLots, mock(StockMovementRepository.class));
        qrService = new DistributorQrService(qrCodes, mock(HarvestLotRepository.class), service);
        ReflectionTestUtils.setField(qrService, "shipmentItemRepository", shipmentItems);
        ReflectionTestUtils.setField(service, "shipmentItemRepository", shipmentItems);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItems);
        ReflectionTestUtils.setField(service, "stockReservationRepository", stockReservations);
        ReflectionTestUtils.setField(service, "stockBalanceRepository", stockBalances);
        ReflectionTestUtils.setField(service, "distributorQrService", qrService);
        ReflectionTestUtils.setField(service, "distributorShipmentChatService", chatService);

        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(any())).thenReturn(List.of());
        when(receipts.findByShipmentId(any())).thenReturn(Optional.empty());
        when(shipmentItems.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(qrCodes.save(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void task22_oneOrderTwoShipmentsOnlyDeliveredWhenSecondShipmentCompletes() {
        Order order = Order.builder().id(10L).orderCode("ORD-22").status("SHIPPING").paymentMethod("COD").build();
        OrderItem oi1 = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("5 kg").price(10000L)
                .fulfillmentStatus(OrderItemFulfillmentStatus.SHIPPING).build();
        OrderItem oi2 = OrderItem.builder().id(102L).order(order).productId("2").name("Cà chua").qty("5 kg").price(10000L)
                .fulfillmentStatus(OrderItemFulfillmentStatus.SHIPPING).build();
        order.setItems(List.of(oi1, oi2));

        Shipment s1 = Shipment.builder().id(1L).shipmentCode("SHIP-1").orderCodes("ORD-22").distributorEmail("dist@example.com").status("IN_TRANSIT").build();
        Shipment s2 = Shipment.builder().id(2L).shipmentCode("SHIP-2").orderCodes("ORD-22").distributorEmail("dist@example.com").status("IN_TRANSIT").build();
        ShipmentItem si1 = ShipmentItem.builder().id(1001L).shipment(s1).orderItem(oi1).productId("1").lotCode("LOT-1").qrCode("QR-1")
                .plannedQuantity(new BigDecimal("5.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();
        ShipmentItem si2 = ShipmentItem.builder().id(1002L).shipment(s2).orderItem(oi2).productId("2").lotCode("LOT-2").qrCode("QR-2")
                .plannedQuantity(new BigDecimal("5.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();

        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(s1));
        when(shipments.findByCodeForUpdate("SHIP-2")).thenReturn(Optional.of(s2));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-1")).thenReturn(Optional.of(s1));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-2")).thenReturn(Optional.of(s2));
        when(qrCodes.findByCode("QR-1")).thenReturn(Optional.of(DistributorQrCode.builder()
                .code("QR-1").batchCode("LOT-1").shipmentCode("SHIP-1").shipmentItemId(1001L)
                .generatedBy("dist@example.com").active(true).build()));
        when(qrCodes.findByCode("QR-2")).thenReturn(Optional.of(DistributorQrCode.builder()
                .code("QR-2").batchCode("LOT-2").shipmentCode("SHIP-2").shipmentItemId(1002L)
                .generatedBy("dist@example.com").active(true).build()));
        when(qrCodes.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-22"))).thenReturn(List.of(order));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(1L)).thenReturn(List.of(si1));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(2L)).thenReturn(List.of(si2));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(101L)).thenReturn(List.of(si1));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(102L)).thenReturn(List.of(si2));
        when(shipmentItems.findWithShipmentAndOrderItemByOrderId(10L)).thenReturn(List.of(si1, si2));

        service.receiveItems("SHIP-1", new ReceiveShipmentItemsRequest("Khách", "090", null, "Nhận 1", null,
                List.of(new ReceiveShipmentItemsRequest.ReceiveItemLine(1001L, "QR-1", new BigDecimal("5.000"), BigDecimal.ZERO, "DELIVERED", null, null))), "dist@example.com", false);
        assertEquals("SHIPPING", order.getStatus());

        service.receiveItems("SHIP-2", new ReceiveShipmentItemsRequest("Khách", "090", null, "Nhận 2", null,
                List.of(new ReceiveShipmentItemsRequest.ReceiveItemLine(1002L, "QR-2", new BigDecimal("5.000"), BigDecimal.ZERO, "DELIVERED", null, null))), "dist@example.com", false);
        assertEquals("DELIVERED", order.getStatus());
    }

    @Test
    void task23_rejectsOverAllocation7Plus4OutOf10Kg() {
        UUID whId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        UUID balId = UUID.randomUUID();
        Order order = Order.builder().id(10L).orderCode("ORD-23").status("PROCESSING").build();
        OrderItem oi = OrderItem.builder().id(101L).order(order).productId("1").name("Rau").qty("10 kg").price(10000L).build();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho").active(true).build();
        StockReservation res = new StockReservation();
        res.setId(resId);
        res.setOrderId(10L);
        res.setWarehouseId(whId);
        res.setStatus(StockReservation.Status.ACTIVE);
        res.setExpiresAt(Instant.now().plusSeconds(3600));
        res.setLines(List.of(new StockReservation.Allocation(balId, new BigDecimal("10.000"))));
        StockBalance bal = new StockBalance();
        bal.setId(balId);
        bal.setWarehouseId(whId);
        bal.setLocationId(UUID.randomUUID());
        bal.setLotId("101");
        bal.setLotCode("LOT-10");
        bal.setProductId("SKU:1");
        bal.setQuantityKg(new BigDecimal("10.000"));

        when(orderItems.findByIdForUpdate(101L)).thenReturn(Optional.of(oi));
        when(warehouses.findById(whId)).thenReturn(Optional.of(wh));
        when(stockReservations.findByIdAndWarehouseId(resId, whId)).thenReturn(Optional.of(res));
        when(stockBalances.findByWarehouseIdAndIdIn(whId, List.of(balId))).thenReturn(List.of(bal));
        when(warehouseLots.get("101")).thenReturn(new LotSummary("101", "SKU:1", "LOT-10", LocalDate.now().plusDays(5), new BigDecimal("10.000"), "kg", "APPROVED"));
        when(shipmentItems.sumActivePlannedQuantityByOrderItemIdAndLotCode(101L, "LOT-10")).thenReturn(new BigDecimal("7.000"));
        when(shipmentItems.sumActivePlannedQuantityByOrderItemId(101L)).thenReturn(new BigDecimal("7.000"));

        var reqB = new CreateShipmentRequest("SHIP-B", null, "B", "090", "51H", "Kho", "Khách", "Rau", null, 4.0, null, null, null, null, null, null,
                List.of(new CreateShipmentItemRequest(101L, whId, null, resId, "LOT-10", null, new BigDecimal("4.000"), "kg")));
        assertThrows(ConflictException.class, () -> service.create(reqB, "dist@example.com", false));
    }

    @Test
    void task24_rejectsWrongLotQrWithoutCreatingReceiptOrChangingStatus() {
        Shipment s = Shipment.builder().id(1L).shipmentCode("SHIP-24").distributorEmail("dist@example.com").status("IN_TRANSIT").build();
        ShipmentItem si = ShipmentItem.builder().id(1001L).shipment(s).productId("1").lotCode("LOT-A").qrCode("QR-LOT-A")
                .plannedQuantity(new BigDecimal("5.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();
        DistributorQrCode qrB = DistributorQrCode.builder().code("QR-LOT-B").batchCode("LOT-B").shipmentCode("SHIP-24").shipmentItemId(1001L)
                .generatedBy("dist@example.com").active(true).build();

        when(shipments.findByCodeForUpdate("SHIP-24")).thenReturn(Optional.of(s));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-24")).thenReturn(Optional.of(s));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(1L)).thenReturn(List.of(si));
        when(qrCodes.findByCode("QR-LOT-B")).thenReturn(Optional.of(qrB));

        var req = new ReceiveShipmentItemsRequest("Khách", "090", null, "Test", null,
                List.of(new ReceiveShipmentItemsRequest.ReceiveItemLine(1001L, "QR-LOT-B", new BigDecimal("5.000"), BigDecimal.ZERO, "DELIVERED", null, null)));
        assertThrows(ConflictException.class, () -> service.receiveItems("SHIP-24", req, "dist@example.com", false));
        assertEquals("IN_TRANSIT", s.getStatus());
        assertEquals(ShipmentItemStatus.IN_TRANSIT, si.getItemStatus());
        verify(receipts, never()).save(any());
    }

    @Test
    void task25_and_task27_partialDamagedEmitsIncidentChatAndNotificationAndRetryIsIdempotent() {
        Order order = Order.builder().id(10L).orderCode("ORD-25").status("SHIPPING").paymentMethod("COD").build();
        OrderItem oi = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("10 kg").price(10000L)
                .fulfillmentStatus(OrderItemFulfillmentStatus.SHIPPING).build();
        order.setItems(List.of(oi));

        Shipment s = Shipment.builder().id(1L).shipmentCode("SHIP-25").orderCodes("ORD-25").distributorEmail("dist@example.com").status("IN_TRANSIT").build();
        ShipmentItem si = ShipmentItem.builder().id(1001L).shipment(s).orderItem(oi).productId("1").lotCode("LOT-25").qrCode("QR-25")
                .plannedQuantity(new BigDecimal("10.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();

        when(shipments.findByCodeForUpdate("SHIP-25")).thenReturn(Optional.of(s));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-25")).thenReturn(Optional.of(s));
        when(qrCodes.findByCode("QR-25")).thenReturn(Optional.of(DistributorQrCode.builder()
                .code("QR-25").batchCode("LOT-25").shipmentCode("SHIP-25").shipmentItemId(1001L)
                .generatedBy("dist@example.com").active(true).build()));
        when(qrCodes.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-25"))).thenReturn(List.of(order));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(1L)).thenReturn(List.of(si));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(101L)).thenReturn(List.of(si));
        when(shipmentItems.findWithShipmentAndOrderItemByOrderId(10L)).thenReturn(List.of(si));

        var req = new ReceiveShipmentItemsRequest("Khách", "090", null, "Kiểm đếm", "https://img/header.jpg",
                List.of(new ReceiveShipmentItemsRequest.ReceiveItemLine(1001L, "QR-25", new BigDecimal("7.000"), new BigDecimal("2.000"), "DAMAGED", "Thiếu 1kg, hỏng 2kg", "https://img/dmg.jpg")));

        service.receiveItems("SHIP-25", req, "dist@example.com", false);
        assertEquals(ShipmentItemStatus.DAMAGED, si.getItemStatus());
        assertEquals("PARTIAL", order.getStatus());
        verify(notifications, times(1)).notifyAdmins(eq(DistributorNotificationType.INCIDENT_REPORTED), any(), any(), eq("SHIP-25"));
        verify(chatService, times(1)).send(eq("SHIP-25"), any(), eq("dist@example.com"), eq(false));

        // Task 27: Retry / double-click receive does not duplicate receipt, notification, or chat
        service.receiveItems("SHIP-25", req, "dist@example.com", false);
        verify(receipts, times(1)).save(any());
        verify(notifications, times(1)).notifyAdmins(eq(DistributorNotificationType.INCIDENT_REPORTED), any(), any(), eq("SHIP-25"));
        verify(chatService, times(1)).send(eq("SHIP-25"), any(), eq("dist@example.com"), eq(false));
    }

    @Test
    void task26_distributorBCannotAccessShipmentAItemsOrReceive() {
        Shipment sA = Shipment.builder().id(1L).shipmentCode("SHIP-A").distributorEmail("distA@example.com").status("IN_TRANSIT").build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-A")).thenReturn(Optional.of(sA));
        when(shipments.findByCodeForUpdate("SHIP-A")).thenReturn(Optional.of(sA));

        assertThrows(AccessDeniedException.class, () -> service.items("SHIP-A", "distB@example.com", false));
        var req = new ReceiveShipmentItemsRequest("Khách", "090", null, "Test", null,
                List.of(new ReceiveShipmentItemsRequest.ReceiveItemLine(1001L, "QR-1", BigDecimal.ONE, BigDecimal.ZERO, "DELIVERED", null, null)));
        assertThrows(AccessDeniedException.class, () -> service.receiveItems("SHIP-A", req, "distB@example.com", false));
    }
}

