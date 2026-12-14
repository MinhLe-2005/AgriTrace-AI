package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotSummary;
import com.example.myfullstackapp.entity.*;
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
import static org.mockito.Mockito.*;

class DistributorShipmentTasks6To9Test {

    private ShipmentRepository shipments;
    private ShipmentTrackingEventRepository trackingEvents;
    private ShipmentReceiptRepository receipts;
    private OrderRepository orders;
    private WarehouseOrderQuery warehouseOrders;
    private WarehouseRepository warehouses;
    private WarehouseLotQuery warehouseLots;
    private ShipmentItemRepository shipmentItems;
    private OrderItemRepository orderItems;
    private StockReservationRepository stockReservations;
    private WarehouseDocumentLineRepository documentLines;
    private StockBalanceRepository stockBalances;
    private ProductRepository products;
    private DistributorShipmentService service;

    @BeforeEach
    void setUp() {
        shipments = mock(ShipmentRepository.class);
        trackingEvents = mock(ShipmentTrackingEventRepository.class);
        receipts = mock(ShipmentReceiptRepository.class);
        orders = mock(OrderRepository.class);
        warehouseOrders = mock(WarehouseOrderQuery.class);
        warehouses = mock(WarehouseRepository.class);
        warehouseLots = mock(WarehouseLotQuery.class);
        shipmentItems = mock(ShipmentItemRepository.class);
        orderItems = mock(OrderItemRepository.class);
        stockReservations = mock(StockReservationRepository.class);
        documentLines = mock(WarehouseDocumentLineRepository.class);
        stockBalances = mock(StockBalanceRepository.class);
        products = mock(ProductRepository.class);

        service = new DistributorShipmentService(
                shipments, trackingEvents, mock(DistributorShipmentChatService.class), receipts, orders, mock(HarvestLotRepository.class),
                mock(ApplicationEventPublisher.class), mock(DistributorNotificationService.class),
                warehouseOrders, mock(WarehouseDocumentRepository.class), warehouses,
                warehouseLots, mock(StockMovementRepository.class));
        ReflectionTestUtils.setField(service, "shipmentItemRepository", shipmentItems);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItems);
        ReflectionTestUtils.setField(service, "stockReservationRepository", stockReservations);
        ReflectionTestUtils.setField(service, "warehouseDocumentLineRepository", documentLines);
        ReflectionTestUtils.setField(service, "stockBalanceRepository", stockBalances);
        ReflectionTestUtils.setField(service, "productRepository", products);

        when(shipments.findByShipmentCodeIgnoreCase(any())).thenReturn(Optional.empty());
        when(shipments.save(any())).thenAnswer(inv -> {
            Shipment s = inv.getArgument(0);
            if (s.getId() == null) s.setId(new Random().nextLong(100, 999));
            return s;
        });
        when(shipmentItems.save(any())).thenAnswer(inv -> {
            ShipmentItem si = inv.getArgument(0);
            if (si.getId() == null) si.setId(new Random().nextLong(1000, 9999));
            return si;
        });
        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(any())).thenReturn(List.of());
        when(receipts.findByShipmentId(any())).thenReturn(Optional.empty());
        when(warehouseOrders.preparation(any())).thenReturn(Map.of());
    }

    @Test
    void task6_splitsOneOrderAcrossTwoShipmentsAndPreservesFirstShipmentCode() {
        UUID whId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        UUID balId = UUID.randomUUID();
        Order order = Order.builder().id(10L).orderCode("ORD-SPLIT").status("PROCESSING").build();
        OrderItem oi = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("10 kg").price(10000L).build();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho Đà Lạt").active(true).build();

        StockReservation reservation = new StockReservation();
        reservation.setId(resId);
        reservation.setOrderId(10L);
        reservation.setWarehouseId(whId);
        reservation.setStatus(StockReservation.Status.ACTIVE);
        reservation.setExpiresAt(Instant.now().plusSeconds(3600));
        reservation.setLines(List.of(new StockReservation.Allocation(balId, new BigDecimal("10.000"))));

        StockBalance balance = new StockBalance();
        balance.setId(balId);
        balance.setWarehouseId(whId);
        balance.setLocationId(UUID.randomUUID());
        balance.setLotId("101");
        balance.setLotCode("LOT-DL-001");
        balance.setProductId("SKU:1");
        balance.setQuantityKg(new BigDecimal("10.000"));
        balance.setHeld(false);

        when(orderItems.findByIdForUpdate(101L)).thenReturn(Optional.of(oi));
        when(warehouses.findById(whId)).thenReturn(Optional.of(wh));
        when(stockReservations.findByIdAndWarehouseId(resId, whId)).thenReturn(Optional.of(reservation));
        when(stockBalances.findByWarehouseIdAndIdIn(whId, List.of(balId))).thenReturn(List.of(balance));
        when(warehouseLots.get("101")).thenReturn(new LotSummary(
                "101", "SKU:1", "LOT-DL-001", LocalDate.now().plusDays(5), new BigDecimal("10.000"), "kg", "APPROVED"));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-SPLIT"))).thenReturn(List.of(order));

        when(shipmentItems.sumActivePlannedQuantityByOrderItemIdAndLotCode(101L, "LOT-DL-001")).thenReturn(BigDecimal.ZERO);
        when(shipmentItems.sumActivePlannedQuantityByOrderItemId(101L)).thenReturn(BigDecimal.ZERO);
        var req1 = new CreateShipmentRequest("SHIP-001", null, "A", "090", "51H", "Kho Đà Lạt", "Khách",
                "Xà lách", null, 4.0, null, null, null, null, null, null,
                List.of(new CreateShipmentItemRequest(101L, whId, null, resId, "LOT-DL-001", "QR-1", new BigDecimal("6.000"), "kg")));
        service.create(req1, "dist1@example.com", false);
        assertEquals("SHIP-001", order.getShipmentCode());

        when(shipmentItems.sumActivePlannedQuantityByOrderItemIdAndLotCode(101L, "LOT-DL-001")).thenReturn(new BigDecimal("6.000"));
        when(shipmentItems.sumActivePlannedQuantityByOrderItemId(101L)).thenReturn(new BigDecimal("6.000"));
        var req2 = new CreateShipmentRequest("SHIP-002", null, "B", "091", "51H2", "Kho Đà Lạt", "Khách",
                "Xà lách", null, 4.0, null, null, null, null, null, null,
                List.of(new CreateShipmentItemRequest(101L, whId, null, resId, "LOT-DL-001", "QR-2", new BigDecimal("4.000"), "kg")));
        service.create(req2, "dist2@example.com", false);
        assertEquals("SHIP-001", order.getShipmentCode());
    }

    @Test
    void task7_and_task9_scopeFulfillmentAndItemsByShipmentDistributor() {
        Order order = Order.builder().id(10L).orderCode("ORD-SCOPE").status("SHIPPING").distributorEmail("distA@example.com").build();
        OrderItem oi1 = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("10 kg").price(10000L)
                .fulfillmentStatus(OrderItemFulfillmentStatus.SHIPPING).build();
        order.setItems(List.of(oi1));

        Shipment sA = Shipment.builder().id(1L).shipmentCode("SHIP-A").status("IN_TRANSIT").distributorEmail("distA@example.com").build();
        Shipment sB = Shipment.builder().id(2L).shipmentCode("SHIP-B").status("PREPARING").distributorEmail("distB@example.com").build();
        ShipmentItem siA = ShipmentItem.builder().id(501L).shipment(sA).orderItem(oi1).productId("1").lotCode("LOT-A").qrCode("QR-A")
                .plannedQuantity(new BigDecimal("6.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();
        ShipmentItem siB = ShipmentItem.builder().id(502L).shipment(sB).orderItem(oi1).productId("1").lotCode("LOT-B").qrCode("QR-B")
                .plannedQuantity(new BigDecimal("4.000")).unit("kg").itemStatus(ShipmentItemStatus.ASSIGNED).build();

        when(orders.findByOrderCode("ORD-SCOPE")).thenReturn(Optional.of(order));
        when(shipmentItems.existsByOrderIdAndDistributorEmail(10L, "distA@example.com")).thenReturn(true);
        when(shipmentItems.existsByOrderIdAndDistributorEmail(10L, "distC@example.com")).thenReturn(false);
        when(shipmentItems.findWithShipmentAndOrderItemByOrderId(10L)).thenReturn(List.of(siA, siB));

        OrderFulfillmentResponse resA = service.orderFulfillment("ORD-SCOPE", "distA@example.com", false);
        assertEquals(1, resA.items().size());
        assertEquals(1, resA.items().getFirst().shipments().size());
        assertEquals("SHIP-A", resA.items().getFirst().shipments().getFirst().shipmentCode());

        assertThrows(AccessDeniedException.class, () -> service.orderFulfillment("ORD-SCOPE", "distC@example.com", false));

        when(shipments.findByShipmentCodeIgnoreCase("SHIP-B")).thenReturn(Optional.of(sB));
        assertThrows(AccessDeniedException.class, () -> service.items("SHIP-B", "distA@example.com", false));
    }

    @Test
    void task8_receivePartialKeepsOrderPartialWhileShipmentBecomesReceived() {
        Order order = Order.builder().id(10L).orderCode("ORD-T8").status("SHIPPING").paymentMethod("COD").build();
        OrderItem oi = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("10 kg").price(10000L)
                .fulfillmentStatus(OrderItemFulfillmentStatus.SHIPPING).build();
        order.setItems(List.of(oi));

        Shipment sA = Shipment.builder().id(1L).shipmentCode("SHIP-A").orderCodes("ORD-T8")
                .distributorEmail("dist@example.com").status("DELIVERED").build();
        ShipmentItem siA = ShipmentItem.builder().id(501L).shipment(sA).orderItem(oi).productId("1").lotCode("LOT-A")
                .plannedQuantity(new BigDecimal("10.000")).unit("kg").itemStatus(ShipmentItemStatus.IN_TRANSIT).build();

        when(shipments.findByCodeForUpdate("SHIP-A")).thenReturn(Optional.of(sA));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-T8"))).thenReturn(List.of(order));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(1L)).thenReturn(List.of(siA));
        when(shipmentItems.findByOrderItemIdOrderByCreatedAtAsc(101L)).thenReturn(List.of(siA));
        when(shipmentItems.findWithShipmentAndOrderItemByOrderId(10L)).thenReturn(List.of(siA));

        var req = new ReceiveShipmentRequest("Khách", "090", "Thiếu 2kg", "QR-A", null, null,
                List.of(new ReceiveShipmentRequest.ReceiveShipmentItemInput(501L, new BigDecimal("8.000"), BigDecimal.ZERO, "PARTIAL", "Thiếu 2kg")));
        ShipmentResponse resp = service.receive("SHIP-A", req, "dist@example.com", false);

        assertEquals("RECEIVED", resp.status());
        assertEquals(ShipmentItemStatus.PARTIAL, siA.getItemStatus());
        assertEquals("PARTIAL", order.getStatus());
    }
}

