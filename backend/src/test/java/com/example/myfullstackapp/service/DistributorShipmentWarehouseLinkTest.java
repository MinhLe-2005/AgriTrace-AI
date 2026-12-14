package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.CreateShipmentItemRequest;
import com.example.myfullstackapp.dto.distributor.CreateShipmentRequest;
import com.example.myfullstackapp.dto.distributor.ShipmentResponse;
import com.example.myfullstackapp.dto.distributor.UpdateShipmentStatusRequest;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotSummary;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class DistributorShipmentWarehouseLinkTest {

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
    private HarvestLotRepository harvestLots;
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
        harvestLots = mock(HarvestLotRepository.class);

        service = new DistributorShipmentService(
                shipments,
                trackingEvents,
                mock(DistributorShipmentChatService.class),
                receipts,
                orders,
                harvestLots,
                mock(ApplicationEventPublisher.class),
                mock(DistributorNotificationService.class),
                warehouseOrders,
                mock(WarehouseDocumentRepository.class),
                warehouses,
                warehouseLots,
                mock(StockMovementRepository.class)
        );
        ReflectionTestUtils.setField(service, "shipmentItemRepository", shipmentItems);
        ReflectionTestUtils.setField(service, "orderItemRepository", orderItems);
        ReflectionTestUtils.setField(service, "stockReservationRepository", stockReservations);
        ReflectionTestUtils.setField(service, "warehouseDocumentLineRepository", documentLines);
        ReflectionTestUtils.setField(service, "stockBalanceRepository", stockBalances);

        when(shipments.findByShipmentCodeIgnoreCase(any())).thenReturn(Optional.empty());
        when(shipments.save(any())).thenAnswer(inv -> {
            Shipment s = inv.getArgument(0);
            if (s.getId() == null) s.setId(99L);
            return s;
        });
        when(shipmentItems.save(any())).thenAnswer(inv -> {
            ShipmentItem si = inv.getArgument(0);
            if (si.getId() == null) si.setId(501L);
            return si;
        });
        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(any())).thenReturn(List.of());
        when(receipts.findByShipmentId(any())).thenReturn(Optional.empty());
        when(warehouseOrders.preparation(any())).thenReturn(java.util.Map.of());
    }

    @Test
    void rejectsManualLotWithoutReservationOrOutboundDocumentLine() {
        UUID whId = UUID.randomUUID();
        var itemReq = new CreateShipmentItemRequest(
                1L, whId, null, null, "LOT-MANUAL-1", null, new BigDecimal("5.000"), "kg");
        var req = new CreateShipmentRequest(
                "SHIP-T5-1", null, "Tai xe A", "0909", "29A-12345",
                "Kho A", "Khach B", "Rau", null, 4.5, null, null,
                null, null, null, null, List.of(itemReq));

        assertThrows(ConflictException.class, () -> service.create(req, "dist@example.com", false));
    }

    @Test
    void rejectsExpiredOrQuarantinedLotAndProductMismatch() {
        UUID whId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        UUID lineId = UUID.randomUUID();
        Order order = Order.builder().id(10L).orderCode("ORD-10").status("PROCESSING").build();
        OrderItem orderItem = OrderItem.builder().id(1L).order(order).productId("PROD-1").name("Xà lách").qty("10 kg").price(10000L).build();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A").active(true).build();

        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(UUID.randomUUID());
        doc.setWarehouseId(whId);
        doc.setType(WarehouseDocument.Type.OUTBOUND);
        doc.setStatus(WarehouseDocument.Status.CONFIRMED);
        doc.setReservationId(resId);

        WarehouseDocumentLine line = new WarehouseDocumentLine();
        line.setId(lineId);
        line.setDocument(doc);
        line.setLotId("101");
        line.setLocationId(UUID.randomUUID());
        line.setQuantityKg(new BigDecimal("10.000"));

        StockReservation reservation = new StockReservation();
        reservation.setId(resId);
        reservation.setOrderId(10L);
        reservation.setWarehouseId(whId);

        when(orderItems.findByIdForUpdate(1L)).thenReturn(Optional.of(orderItem));
        when(warehouses.findById(whId)).thenReturn(Optional.of(wh));
        when(documentLines.findByIdForUpdate(lineId)).thenReturn(Optional.of(line));
        when(stockReservations.findByIdAndWarehouseId(resId, whId)).thenReturn(Optional.of(reservation));

        // 1. Quarantined lot
        when(warehouseLots.get("101")).thenReturn(new LotSummary(
                "101", "SKU:PROD-1", "LOT-101", LocalDate.now().plusDays(5),
                new BigDecimal("20.000"), "kg", "QUARANTINE"));
        var req = new CreateShipmentRequest(
                "SHIP-T5-2", null, "Tai xe A", "0909", "29A-12345",
                "Kho A", "Khach B", "Rau", null, 4.5, null, null,
                null, null, null, null,
                List.of(new CreateShipmentItemRequest(1L, whId, lineId, null, null, null, new BigDecimal("5.000"), "kg")));
        assertThrows(ConflictException.class, () -> service.create(req, "dist@example.com", false));

        // 2. Expired lot
        when(warehouseLots.get("101")).thenReturn(new LotSummary(
                "101", "SKU:PROD-1", "LOT-101", LocalDate.now().minusDays(1),
                new BigDecimal("20.000"), "kg", "APPROVED"));
        assertThrows(ConflictException.class, () -> service.create(req, "dist@example.com", false));

        // 3. Wrong product
        when(warehouseLots.get("101")).thenReturn(new LotSummary(
                "101", "SKU:PROD-OTHER", "LOT-101", LocalDate.now().plusDays(5),
                new BigDecimal("20.000"), "kg", "APPROVED"));
        assertThrows(ConflictException.class, () -> service.create(req, "dist@example.com", false));
    }

    @Test
    void rejectsOverAllocationAcrossTwoShipments() {
        UUID whId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        UUID balId = UUID.randomUUID();
        Order order = Order.builder().id(10L).orderCode("ORD-10").status("PROCESSING").build();
        OrderItem orderItem = OrderItem.builder().id(1L).order(order).productId("PROD-1").name("Xà lách").qty("10 kg").price(10000L).build();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A").active(true).build();

        StockReservation reservation = new StockReservation();
        reservation.setId(resId);
        reservation.setOrderId(10L);
        reservation.setWarehouseId(whId);
        reservation.setStatus(StockReservation.Status.ACTIVE);
        reservation.setExpiresAt(Instant.now().plusSeconds(3600));
        reservation.setLines(List.of(new StockReservation.Allocation(balId, new BigDecimal("8.000"))));

        StockBalance balance = new StockBalance();
        balance.setId(balId);
        balance.setWarehouseId(whId);
        balance.setLocationId(UUID.randomUUID());
        balance.setLotId("101");
        balance.setLotCode("LOT-101");
        balance.setProductId("SKU:PROD-1");
        balance.setQuantityKg(new BigDecimal("8.000"));
        balance.setHeld(false);

        when(orderItems.findByIdForUpdate(1L)).thenReturn(Optional.of(orderItem));
        when(warehouses.findById(whId)).thenReturn(Optional.of(wh));
        when(stockReservations.findByIdAndWarehouseId(resId, whId)).thenReturn(Optional.of(reservation));
        when(stockBalances.findByWarehouseIdAndIdIn(whId, List.of(balId))).thenReturn(List.of(balance));
        when(warehouseLots.get("101")).thenReturn(new LotSummary(
                "101", "SKU:PROD-1", "LOT-101", LocalDate.now().plusDays(5),
                new BigDecimal("20.000"), "kg", "APPROVED"));
        // First shipment already allocated 6kg out of 8kg reserved
        when(shipmentItems.sumActivePlannedQuantityByOrderItemIdAndLotCode(1L, "LOT-101")).thenReturn(new BigDecimal("6.000"));
        when(shipmentItems.sumActivePlannedQuantityByOrderItemId(1L)).thenReturn(new BigDecimal("6.000"));

        var req = new CreateShipmentRequest(
                "SHIP-T5-3", null, "Tai xe A", "0909", "29A-12345",
                "Kho A", "Khach B", "Rau", null, 4.5, null, null,
                null, null, null, null,
                List.of(new CreateShipmentItemRequest(1L, whId, null, resId, "LOT-101", null, new BigDecimal("3.000"), "kg")));

        assertThrows(ConflictException.class, () -> service.create(req, "dist@example.com", false));
    }

    @Test
    void rejectsDepartureWithoutLinkedOutboundDocumentAndTracesReceiptToOutboundDocument() {
        UUID whId = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        UUID lineId = UUID.randomUUID();
        Order order = Order.builder().id(10L).orderCode("ORD-10").status("PROCESSING").paymentMethod("COD").build();
        OrderItem orderItem = OrderItem.builder().id(1L).order(order).productId("PROD-1").name("Xà lách").qty("10 kg").price(10000L).build();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A").active(true).build();
        Shipment shipment = Shipment.builder()
                .id(99L).shipmentCode("SHIP-T5-4").orderCodes("ORD-10")
                .distributorEmail("dist@example.com").status("PREPARING").build();
        ShipmentItem si = ShipmentItem.builder()
                .id(501L).shipment(shipment).orderItem(orderItem).sourceWarehouse(wh)
                .productId("PROD-1").lotCode("LOT-101").plannedQuantity(new BigDecimal("5.000")).unit("kg").build();

        when(shipments.findByCodeForUpdate("SHIP-T5-4")).thenReturn(Optional.of(shipment));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-10"))).thenReturn(List.of(order));
        when(warehouseOrders.hasCompleteHandover(10L, 99L)).thenReturn(true);
        when(shipmentItems.findByShipmentIdOrderByIdAsc(99L)).thenReturn(List.of(si));
        when(documentLines.findWithDocumentByShipmentItemIds(List.of(501L))).thenReturn(List.of());

        var departure = new UpdateShipmentStatusRequest("IN_TRANSIT", "Kho A", null, null, null, null, null, null, null);
        assertThrows(ConflictException.class, () -> service.updateStatus("SHIP-T5-4", departure, "dist@example.com", false));

        // Now link outbound document and receipt, and verify receipt traces back to outbound document
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(whId);
        doc.setType(WarehouseDocument.Type.OUTBOUND);
        doc.setStatus(WarehouseDocument.Status.HANDED_OVER);
        doc.setReservationId(resId);
        doc.setHandoverReference("BB-OUT-1");
        WarehouseDocumentLine line = new WarehouseDocumentLine();
        line.setId(lineId);
        line.setDocument(doc);
        line.setShipmentItem(si);
        line.setLotId("101");

        ShipmentReceipt receipt = ShipmentReceipt.builder()
                .shipment(shipment).receiverName("Khach B").qrValue("QR-101").receivedAt(Instant.now()).build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-T5-4")).thenReturn(Optional.of(shipment));
        when(receipts.findByShipmentId(99L)).thenReturn(Optional.of(receipt));
        when(documentLines.findWithDocumentByShipmentItemIds(List.of(501L))).thenReturn(List.of(line));

        ShipmentResponse response = service.get("SHIP-T5-4", "dist@example.com", false);
        assertNotNull(response.receipt());
        assertEquals(1, response.receipt().outboundDocuments().size());
        assertEquals(docId, response.receipt().outboundDocuments().getFirst().documentId());
        assertEquals(resId, response.receipt().outboundDocuments().getFirst().reservationId());
        assertEquals("BB-OUT-1", response.receipt().outboundDocuments().getFirst().handoverReference());
    }

    @Test
    void rejectsDispatchTimeBeforeHarvestDateOrWarehouseReceipt() {
        UUID whId = UUID.randomUUID();
        Warehouse originWh = Warehouse.builder().id(whId).name("Kho A1").active(true).build();
        HarvestLot lot = HarvestLot.builder().id(77L).code("CB-2026-1211").harvestDate("11/12/2026").build();
        StockBalance balance = new StockBalance();
        balance.setWarehouseId(whId);
        balance.setLotCode("CB-2026-1211");
        balance.setReceivedAt(Instant.parse("2026-12-11T15:42:44Z"));

        when(warehouses.findById(whId)).thenReturn(Optional.of(originWh));
        when(harvestLots.findByCodeIgnoreCase("CB-2026-1211")).thenReturn(Optional.of(lot));
        when(stockBalances.findByLotCodeIgnoreCaseOrderByReceivedAtAsc("CB-2026-1211")).thenReturn(List.of(balance));

        var beforeHarvest = new CreateShipmentRequest(
                "SHIP-BAD-1", List.of(), "Tai xe A", null, "49C-111",
                "Kho A1", "Khach C", "10 kg Ca chua", "CB-2026-1211", 4.5,
                "2026-12-10T11:00:00Z", null, null, null, null, whId, null
        );
        ConflictException ex1 = assertThrows(ConflictException.class,
                () -> service.create(beforeHarvest, "dist@example.com", false));
        assertTrue(ex1.getMessage().contains("thu hoạch"));

        var beforeReceipt = new CreateShipmentRequest(
                "SHIP-BAD-2", List.of(), "Tai xe A", null, "49C-111",
                "Kho A1", "Khach C", "10 kg Ca chua", "CB-2026-1211", 4.5,
                "2026-12-11T10:00:00Z", null, null, null, null, whId, null
        );
        ConflictException ex2 = assertThrows(ConflictException.class,
                () -> service.create(beforeReceipt, "dist@example.com", false));
        assertTrue(ex2.getMessage().contains("nhập kho"));
    }
}

