package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.HandoverInput;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.WarehouseDocument;
import com.example.myfullstackapp.entity.WarehouseDocument.Status;
import com.example.myfullstackapp.entity.WarehouseDocument.Type;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.*;

import org.junit.jupiter.api.Test;

import java.util.Optional;
import java.util.UUID;

class WarehouseDocumentHandoverTest {
    private final InventoryService inventory = mock(InventoryService.class);
    private final FefoAllocationService fefo = mock(FefoAllocationService.class);
    private final StockReservationService reservations = mock(StockReservationService.class);
    private final WarehouseDocumentRepository documents = mock(WarehouseDocumentRepository.class);
    private final StockMovementRepository movements = mock(StockMovementRepository.class);
    private final WarehouseLotQuery lots = mock(WarehouseLotQuery.class);
    private final StockBalanceRepository balances = mock(StockBalanceRepository.class);
    private final QualityInspectionRepository inspections = mock(QualityInspectionRepository.class);
    private final ShipmentRepository shipments = mock(ShipmentRepository.class);
    private final OrderRepository orders = mock(OrderRepository.class);
    private final DistributorShipmentService distributorShipments = mock(DistributorShipmentService.class);

    private final WarehouseDocumentService service =
            new WarehouseDocumentService(
                    inventory,
                    fefo,
                    reservations,
                    documents,
                    movements,
                    lots,
                    balances,
                    inspections,
                    shipments,
                    mock(ShipmentItemRepository.class),
                    orders,
                    mock(FarmerWarehouseInventoryService.class),
                    distributorShipments);

    @Test
    void rejectsHandoverToCancelledShipment() {
        UUID warehouseId = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(warehouseId);
        doc.setType(Type.OUTBOUND);
        doc.setStatus(Status.CONFIRMED);
        doc.setCreatedBy("staff");

        Shipment cancelled = Shipment.builder().shipmentCode("SHIP-CANCEL").status("CANCELLED").build();

        when(documents.findScopedForUpdate(docId, warehouseId)).thenReturn(Optional.of(doc));
        when(shipments.findByCodeForUpdate("SHIP-CANCEL")).thenReturn(Optional.of(cancelled));

        assertThrows(
                ConflictException.class,
                () -> service.handover(warehouseId, docId, new HandoverInput("BB-1", "SHIP-CANCEL"), "staff"));
    }

    @Test
    void allowsSupplementingShipmentAfterHandover() {
        UUID warehouseId = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(warehouseId);
        doc.setType(Type.OUTBOUND);
        doc.setStatus(Status.HANDED_OVER);
        doc.setHandoverReference("BB-1");
        doc.setCreatedBy("staff");

        Shipment active = Shipment.builder().shipmentCode("SHIP-ACTIVE").status("PREPARING").build();

        when(documents.findScopedForUpdate(docId, warehouseId)).thenReturn(Optional.of(doc));
        when(shipments.findByCodeForUpdate("SHIP-ACTIVE")).thenReturn(Optional.of(active));
        when(documents.saveAndFlush(any(WarehouseDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        var view = service.handover(warehouseId, docId, new HandoverInput("BB-1", "SHIP-ACTIVE"), "staff");
        assertEquals("SHIP-ACTIVE", view.shipmentCode());
        assertEquals(Status.HANDED_OVER, view.status());
    }

    @Test
    void allowsHandoverToSecondShipmentForMultiWarehouseOrder() {
        UUID warehouseId = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(warehouseId);
        doc.setReservationId(resId);
        doc.setType(Type.OUTBOUND);
        doc.setStatus(Status.CONFIRMED);
        doc.setCreatedBy("staff");

        var reservation = new com.example.myfullstackapp.entity.StockReservation();
        reservation.setOrderId(10L);
        var order = com.example.myfullstackapp.entity.Order.builder()
                .id(10L).orderCode("ORD-MULTI").shipmentCode("SHIP-DONG").status("SHIPPING").build();
        Shipment secondShipment = Shipment.builder()
                .id(2L).shipmentCode("SHIP-TAY").orderCodes("ORD-MULTI").status("PREPARING").build();

        when(documents.findScopedForUpdate(docId, warehouseId)).thenReturn(Optional.of(doc));
        when(reservations.get(warehouseId, resId)).thenReturn(reservation);
        when(orders.findById(10L)).thenReturn(Optional.of(order));
        when(shipments.findByCodeForUpdate("SHIP-TAY")).thenReturn(Optional.of(secondShipment));
        when(documents.saveAndFlush(any(WarehouseDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        var view = service.handover(warehouseId, docId, new HandoverInput("BB-TAY", "SHIP-TAY"), "staff");
        assertEquals("SHIP-TAY", view.shipmentCode());
        assertEquals(Status.HANDED_OVER, view.status());
    }

    @Test
    void rejectsHandoverOnConfirmedIntraWarehouseTransfer() {
        UUID warehouseId = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(warehouseId);
        doc.setTargetWarehouseId(warehouseId);
        doc.setType(Type.TRANSFER);
        doc.setStatus(Status.CONFIRMED);
        doc.setCreatedBy("staff");

        when(documents.findScopedForUpdate(docId, warehouseId)).thenReturn(Optional.of(doc));

        assertThrows(
                ConflictException.class,
                () -> service.handover(warehouseId, docId, new HandoverInput("BB-LOCAL", null), "staff"));
    }

    @Test
    void intraWarehouseTransferChecksTargetLocationCapacityOnly() {
        UUID warehouseId = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        UUID rackA = UUID.randomUUID();
        UUID rackB = UUID.randomUUID();

        var warehouse = com.example.myfullstackapp.entity.Warehouse.builder()
                .id(warehouseId).name("Kho A").location("HCM")
                .capacityTons(new java.math.BigDecimal("10.00")).active(true).build();
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(warehouseId);
        doc.setTargetWarehouseId(warehouseId);
        doc.setType(Type.TRANSFER);
        doc.setStatus(Status.DRAFT);
        doc.setCreatedBy("staff");
        var line = new com.example.myfullstackapp.entity.WarehouseDocumentLine();
        line.setDocument(doc);
        line.setLotId("1");
        line.setLocationId(rackA);
        line.setTargetLocationId(rackB);
        line.setQuantityKg(new java.math.BigDecimal("2000"));
        doc.getLines().add(line);

        var scope = mock(WarehouseDocumentRepository.LockScope.class);
        when(scope.getWarehouseId()).thenReturn(warehouseId);
        when(scope.getTargetWarehouseId()).thenReturn(warehouseId);
        when(documents.findLockScopeByIdAndWarehouseId(docId, warehouseId)).thenReturn(Optional.of(scope));
        when(documents.findScopedForUpdate(docId, warehouseId)).thenReturn(Optional.of(doc));
        when(inventory.requireWarehouse(warehouseId)).thenReturn(warehouse);
        when(lots.get("1")).thenReturn(new com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotSummary(
                "1", "SKU:1", "LOT-1", java.time.LocalDate.now().plusDays(10),
                new java.math.BigDecimal("5000"), "KG", "APPROVED"));
        when(documents.saveAndFlush(any(WarehouseDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        var view = service.confirm(warehouseId, docId, "staff");
        assertEquals(Status.CONFIRMED, view.status());
        verify(inventory).checkLocationCapacity(warehouseId, rackB, new java.math.BigDecimal("2000"));
        verify(inventory, never()).checkCapacity(any(), any(), any());
    }

    @Test
    void handoverWithoutExplicitCodePicksWarehouseMatchingShipmentInSplitOrder() {
        UUID warehouseB = UUID.randomUUID();
        UUID warehouseA = UUID.randomUUID();
        UUID docId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        WarehouseDocument doc = new WarehouseDocument();
        doc.setId(docId);
        doc.setWarehouseId(warehouseB);
        doc.setReservationId(resId);
        doc.setType(Type.OUTBOUND);
        doc.setStatus(Status.CONFIRMED);
        doc.setCreatedBy("staff");

        var reservation = new com.example.myfullstackapp.entity.StockReservation();
        reservation.setOrderId(20L);
        var order = com.example.myfullstackapp.entity.Order.builder()
                .id(20L).orderCode("ORD-SPLIT-2").shipmentCode("SHIP-A").status("SHIPPING").build();
        Shipment shipA = Shipment.builder()
                .id(1L).shipmentCode("SHIP-A").originWarehouseId(warehouseA).orderCodes("ORD-SPLIT-2").status("IN_TRANSIT").build();
        Shipment shipB = Shipment.builder()
                .id(2L).shipmentCode("SHIP-B").originWarehouseId(warehouseB).orderCodes("ORD-SPLIT-2").status("PREPARING").build();

        when(documents.findScopedForUpdate(docId, warehouseB)).thenReturn(Optional.of(doc));
        when(reservations.get(warehouseB, resId)).thenReturn(reservation);
        when(orders.findById(20L)).thenReturn(Optional.of(order));
        when(shipments.findActiveShipmentsForOrderCode("ORD-SPLIT-2")).thenReturn(java.util.List.of(shipA, shipB));
        when(shipments.findByCodeForUpdate("SHIP-B")).thenReturn(Optional.of(shipB));
        when(documents.saveAndFlush(any(WarehouseDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        var view = service.handover(warehouseB, docId, new HandoverInput("BB-SPLIT-B", null), "staff");
        assertEquals("SHIP-B", view.shipmentCode());
        assertEquals(Status.HANDED_OVER, view.status());
    }
}
