package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.traceability.TraceabilityChainResponse;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.ShipmentReceipt;
import com.example.myfullstackapp.entity.ShipmentTrackingEvent;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.BatchWarehouseTraceQuery;
import com.example.myfullstackapp.repository.ShipmentReceiptRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.ShipmentTrackingEventRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TraceabilityChainServiceTest {
    private final HarvestLotRepository lots = mock(HarvestLotRepository.class);
    private final TraceabilityRecordRepository legacy = mock(TraceabilityRecordRepository.class);
    private final ShipmentRepository shipments = mock(ShipmentRepository.class);
    private final ShipmentTrackingEventRepository tracking = mock(ShipmentTrackingEventRepository.class);
    private final ShipmentReceiptRepository receipts = mock(ShipmentReceiptRepository.class);
    private final BatchWarehouseTraceQuery ledger = mock(BatchWarehouseTraceQuery.class);
    private final TraceabilityChainService service = new TraceabilityChainService(
            lots, legacy, ledger, shipments, tracking, receipts);

    @Test
    void buildsARealFarmToDeliveryChainForAPersistedLot() {
        HarvestLot lot = HarvestLot.builder()
                .code("LOT-1")
                .product("Rau cải")
                .farmName("Nông trại A")
                .harvestDate("2026-11-01")
                .expiryDate("2026-11-10")
                .createdAt(LocalDateTime.of(2026, 10, 30, 8, 0))
                .build();
        Shipment shipment = Shipment.builder()
                .id(10L)
                .shipmentCode("SHIP-1")
                .lotCode("LOT-1")
                .driverName("Tài xế A")
                .vehicleNumber("51A-123.45")
                .origin("Kho A")
                .destination("Khách B")
                .productSummary("Rau cải")
                .status("DELIVERED")
                .dispatchTime(Instant.parse("2026-11-02T01:00:00Z"))
                .actualArrival(Instant.parse("2026-11-02T04:00:00Z"))
                .createdAt(Instant.parse("2026-11-02T00:00:00Z"))
                .build();
        ShipmentTrackingEvent event = ShipmentTrackingEvent.builder()
                .shipment(shipment)
                .location("Trạm kiểm tra")
                .temperatureC(4.2)
                .status("ON_SCHEDULE")
                .eventTime(Instant.parse("2026-11-02T02:00:00Z"))
                .build();
        ShipmentReceipt receipt = ShipmentReceipt.builder()
                .shipment(shipment)
                .receiverName("Người nhận B")
                .receiverPhone("0900000000")
                .qrValue("QR-1")
                .receivedAt(Instant.parse("2026-11-02T04:00:00Z"))
                .build();


        when(lots.findByCodeIgnoreCase("LOT-1")).thenReturn(Optional.of(lot));
        when(legacy.findByBatchCodeIgnoreCase("LOT-1")).thenReturn(Optional.empty());
        when(ledger.dispatches("LOT-1")).thenReturn(List.of(new BatchWarehouseTraceQuery.Dispatch(10L, java.math.BigDecimal.TEN, shipment.getDispatchTime())));
        when(shipments.findAllById(List.of(10L))).thenReturn(List.of(shipment));
        when(tracking.findByShipmentIdInOrderByEventTimeAsc(List.of(10L))).thenReturn(List.of(event));
        when(receipts.findByShipmentIdIn(List.of(10L))).thenReturn(List.of(receipt));

        TraceabilityChainResponse response = service.traceByBatchCode(" LOT-1 ");

        assertEquals("LOT-1", response.batchCode());
        assertEquals("Rau cải", response.productName());
        assertEquals("Nông trại A", response.farm().name());
        assertEquals("SHIP-1", response.shipments().getFirst().shipmentCode());
        assertEquals("ON_SCHEDULE", response.shipments().getFirst().trackingEvents().getFirst().status());
        assertEquals(receipt.getReceivedAt(), response.delivery().receivedAt());
        assertEquals("DELIVERED", response.timeline().getLast().stage());
    }

    @Test
    void rejectsAnUnknownBatch() {
        when(lots.findByCodeIgnoreCase("UNKNOWN")).thenReturn(Optional.empty());
        when(legacy.findByBatchCodeIgnoreCase("UNKNOWN")).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () -> service.traceByBatchCode("UNKNOWN"));
    }

    @Test
    void prioritizeRecordsPlacesShippedAndWarehousedLotsAheadOfLegacySamples() {
        var legacySample = com.example.myfullstackapp.entity.TraceabilityRecord.builder()
                .id(1L).batchCode("DT-MC-2026-11").productName("Sample").build();
        var warehouseLot = com.example.myfullstackapp.entity.TraceabilityRecord.builder()
                .id(15L).batchCode("CX-2026-67").productName("Kale").build();
        var shippedLot = com.example.myfullstackapp.entity.TraceabilityRecord.builder()
                .id(12L).batchCode("XL-2026-1211").productName("Lettuce").build();
        when(ledger.lotTraceScores()).thenReturn(java.util.Map.of(
                "CX-2026-67", 2,
                "XL-2026-1211", 3
        ));

        var ordered = service.prioritizeRecords(List.of(legacySample, warehouseLot, shippedLot));
        assertEquals(List.of("XL-2026-1211", "CX-2026-67", "DT-MC-2026-11"),
                ordered.stream().map(com.example.myfullstackapp.entity.TraceabilityRecord::getBatchCode).toList());
    }

    @Test
    void mergesDirectLotShipmentsWithoutWarehouseHandoverAndDeduplicatesDispatchIds() {
        HarvestLot lot = HarvestLot.builder()
                .code("CX-2026-67")
                .product("Cải xoăn")
                .farmName("Nông trại B")
                .createdAt(java.time.LocalDateTime.of(2026, 11, 1, 8, 0))
                .build();
        Shipment directShipment = Shipment.builder()
                .id(20L)
                .shipmentCode("SHIP-CX-2026-67")
                .lotCode("CX-2026-67")
                .status("RECEIVED")
                .origin("Kho Đà Lạt")
                .plannedQuantityKg(java.math.BigDecimal.valueOf(50))
                .dispatchTime(Instant.parse("2026-11-02T01:00:00Z"))
                .build();
        Shipment cancelledShipment = Shipment.builder()
                .id(21L)
                .shipmentCode("SHIP-CANCELLED")
                .lotCode("CX-2026-67")
                .status("CANCELLED")
                .build();
        ShipmentTrackingEvent realEvent = ShipmentTrackingEvent.builder()
                .shipment(directShipment)
                .temperatureC(4.1)
                .humidityPercent(82.0)
                .status("IN_TRANSIT")
                .note("Qua trạm Lâm Đồng")
                .eventTime(Instant.parse("2026-11-02T02:00:00Z"))
                .build();
        ShipmentTrackingEvent sampleGpsEvent = ShipmentTrackingEvent.builder()
                .shipment(directShipment)
                .temperatureC(3.0)
                .humidityPercent(75.0)
                .status("IN_TRANSIT")
                .note("GPS mẫu demo")
                .eventTime(Instant.parse("2026-11-02T02:30:00Z"))
                .build();
        ShipmentReceipt receipt = ShipmentReceipt.builder()
                .shipment(directShipment)
                .receiverName("Cửa hàng Q1")
                .receiverPhone("0901234567")
                .qrValue("QR-CX")
                .receivedAt(Instant.parse("2026-11-02T05:00:00Z"))
                .build();

        when(lots.findByCodeIgnoreCase("CX-2026-67")).thenReturn(Optional.of(lot));
        when(legacy.findByBatchCodeIgnoreCase("CX-2026-67")).thenReturn(Optional.empty());
        when(ledger.warehouseStops("CX-2026-67")).thenReturn(List.of());
        when(ledger.dispatches("CX-2026-67")).thenReturn(List.of());
        when(shipments.findByLotCodeIgnoreCaseOrderByCreatedAtAsc("CX-2026-67"))
                .thenReturn(List.of(directShipment, cancelledShipment));
        when(tracking.findByShipmentIdInOrderByEventTimeAsc(List.of(20L)))
                .thenReturn(List.of(realEvent, sampleGpsEvent));
        when(receipts.findByShipmentIdIn(List.of(20L))).thenReturn(List.of(receipt));

        TraceabilityChainResponse response = service.traceByBatchCode("CX-2026-67");

        assertEquals(1, response.shipments().size());
        assertEquals("SHIP-CX-2026-67", response.shipments().getFirst().shipmentCode());
        assertEquals(1, response.shipments().getFirst().trackingEvents().size());
        assertEquals(receipt.getReceivedAt(), response.delivery().receivedAt());
        assertEquals("DISPATCH", response.timeline().get(1).stage());
        assertEquals("DELIVERED", response.timeline().getLast().stage());
    }

    @Test
    void labelsInterWarehouseShipmentAsTransferInTimeline() {
        var whA = java.util.UUID.randomUUID();
        var whB = java.util.UUID.randomUUID();
        Shipment transfer = Shipment.builder()
                .id(30L)
                .shipmentCode("SHIP-TRF-1")
                .lotCode("LOT-TRF")
                .originWarehouseId(whA)
                .destinationWarehouseId(whB)
                .origin("Kho Đà Lạt")
                .destination("Kho TP.HCM")
                .status("IN_TRANSIT")
                .dispatchTime(Instant.parse("2026-12-10T03:00:00Z"))
                .build();
        when(lots.findByCodeIgnoreCase("LOT-TRF")).thenReturn(Optional.empty());
        when(legacy.findByBatchCodeIgnoreCase("LOT-TRF")).thenReturn(Optional.empty());
        when(ledger.warehouseStops("LOT-TRF")).thenReturn(List.of());
        when(ledger.dispatches("LOT-TRF")).thenReturn(List.of());
        when(shipments.findByLotCodeIgnoreCaseOrderByCreatedAtAsc("LOT-TRF")).thenReturn(List.of(transfer));
        when(tracking.findByShipmentIdInOrderByEventTimeAsc(List.of(30L))).thenReturn(List.of());
        when(receipts.findByShipmentIdIn(List.of(30L))).thenReturn(List.of());

        TraceabilityChainResponse response = service.traceByBatchCode("LOT-TRF");

        assertEquals("TRANSFER", response.timeline().getFirst().stage());
        assertEquals("Kho Đà Lạt → Kho TP.HCM", response.timeline().getFirst().location());
    }

    @Test
    void fallsBackToActiveProductMetadataWhenBatchHasNoHarvestLotRecord() {
        var productRepo = mock(com.example.myfullstackapp.repository.ProductRepository.class);
        service.setProducts(productRepo);
        var product = com.example.myfullstackapp.entity.Product.builder()
                .id("dddd5555")
                .batchCode("SP-KL-05")
                .name("Cải Xoăn Kale Hữu Cơ Dinh Dưỡng")
                .farm("Nông Trại Xanh Thủy Canh Đà Lạt")
                .origin("Lâm Đồng")
                .cert("Organic")
                .cultivation("Canh tác chuẩn Organic")
                .harvest("Thu hoạch tươi sáng sớm")
                .build();
        when(lots.findByCodeIgnoreCase("SP-KL-05")).thenReturn(Optional.empty());
        when(legacy.findByBatchCodeIgnoreCase("SP-KL-05")).thenReturn(Optional.empty());
        when(productRepo.findByBatchCodeIgnoreCase("SP-KL-05")).thenReturn(Optional.of(product));
        when(ledger.warehouseStops("SP-KL-05")).thenReturn(List.of());
        when(ledger.dispatches("SP-KL-05")).thenReturn(List.of());
        when(shipments.findByLotCodeIgnoreCaseOrderByCreatedAtAsc("SP-KL-05")).thenReturn(List.of());

        TraceabilityChainResponse response = service.traceByBatchCode("SP-KL-05");

        assertEquals("SP-KL-05", response.batchCode());
        assertEquals("PRODUCT_CATALOG", response.source());
        assertEquals("Cải Xoăn Kale Hữu Cơ Dinh Dưỡng", response.productName());
        assertEquals("Nông Trại Xanh Thủy Canh Đà Lạt", response.farm().name());
        assertEquals("Organic", response.farm().certification());
        assertEquals("Thu hoạch tươi sáng sớm", response.harvest().harvestDate());
    }
}
