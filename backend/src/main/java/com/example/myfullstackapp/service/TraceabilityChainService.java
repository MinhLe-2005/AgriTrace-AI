package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.traceability.TraceabilityChainResponse;
import com.example.myfullstackapp.dto.traceability.TraceabilityChainResponse.*;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class TraceabilityChainService {
    private static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final HarvestLotRepository harvestLots;
    private final TraceabilityRecordRepository legacyRecords;
    private final BatchWarehouseTraceQuery ledger;
    private final ShipmentRepository shipments;
    private final ShipmentTrackingEventRepository trackingEvents;
    private final ShipmentReceiptRepository receipts;
    private ProductRepository products;

    @Autowired(required = false)
    void setProducts(ProductRepository products) {
        this.products = products;
    }

    @Transactional(readOnly = true)
    public List<TraceabilityRecord> prioritizeRecords(List<TraceabilityRecord> records) {
        if (records == null || records.size() <= 1) return records;
        Map<String, Integer> scores = ledger.lotTraceScores();
        return records.stream()
                .sorted(Comparator
                        .<TraceabilityRecord>comparingInt(r ->
                                scores.getOrDefault(r.getBatchCode() == null ? "" : r.getBatchCode().trim().toUpperCase(Locale.ROOT), 0))
                        .reversed()
                        .thenComparing(Comparator.comparing(TraceabilityRecord::getId, Comparator.nullsLast(Comparator.reverseOrder()))))
                .toList();
    }

    /**
     * Chỉ giữ lại các lô hiện đang có hàng khả dụng trong kho và chưa hết hạn để hiển thị trên trang truy xuất QR.
     */
    @Transactional(readOnly = true)
    public List<TraceabilityRecord> activeInStockRecords(List<TraceabilityRecord> records) {
        if (records == null || records.isEmpty()) return List.of();
        Set<String> activeCodes = ledger.activeInStockLotCodes();
        return prioritizeRecords(records).stream()
                .filter(r -> r.getBatchCode() != null
                        && activeCodes.contains(r.getBatchCode().trim().toUpperCase(Locale.ROOT)))
                .toList();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public TraceabilityChainResponse traceByBatchCode(String requestedCode) {
        if (requestedCode == null || requestedCode.isBlank())
            throw new IllegalArgumentException("Mã lô không được để trống");
        String code = requestedCode.trim();
        var lot = harvestLots.findByCodeIgnoreCase(code).orElse(null);
        var legacy = legacyRecords.findByBatchCodeIgnoreCase(code).orElse(null);
        var product = products == null ? null : products.findByBatchCodeIgnoreCase(code).orElse(null);
        var stops = ledger.warehouseStops(code);
        var dispatches = ledger.dispatches(code);
        var rawDirectShipments = shipments.findByLotCodeIgnoreCaseOrderByCreatedAtAsc(code);
        var directShipments = rawDirectShipments == null ? List.<Shipment>of() : rawDirectShipments.stream()
                .filter(s -> s.getStatus() == null || !"CANCELLED".equalsIgnoreCase(s.getStatus()))
                .toList();
        if (lot == null && legacy == null && product == null && stops.isEmpty() && dispatches.isEmpty() && directShipments.isEmpty())
            throw new ResourceNotFoundException("Không tìm thấy dữ liệu truy xuất cho lô " + code);

        var farm = lot != null
                ? new FarmInfo(lot.getFarmName(), null, lot.getCert(), lot.getCultivation())
                : legacy != null
                        ? new FarmInfo(legacy.getFarmName(), legacy.getLocation(), legacy.getCertType(), null)
                        : product != null
                                ? new FarmInfo(product.getFarm(), product.getOrigin(), product.getCert(), product.getCultivation())
                                : new FarmInfo(null, null, null, null);
        String harvestDate = lot != null
                ? lot.getHarvestDate()
                : legacy != null ? legacy.getHarvestDate() : product != null ? product.getHarvest() : null;
        // Historical records also contain auto-generated lab claims. There is no verified lab-report link.
        var harvest = new HarvestInfo(harvestDate, lot == null ? null : lot.getExpiryDate(), null);
        List<TimelineEvent> timeline = new ArrayList<>();
        if (farm.name() != null)
            timeline.add(new TimelineEvent("FARM", "Nguồn gốc nông trại", farm.name(), farm.location(), null,
                    lot == null || lot.getCreatedAt() == null ? null : lot.getCreatedAt().atZone(BUSINESS_ZONE).toInstant()));
        if (harvestDate != null)
            timeline.add(new TimelineEvent("HARVEST", "Thu hoạch", harvestDate, null, null, dateAtStart(harvestDate)));
        for (var stop : stops)
            timeline.add(new TimelineEvent("WAREHOUSE_IN", "Đã nhập kho", stop.warehouseName(), stop.location(),
                    null, stop.receivedAt()));

        var shipmentViews = new ArrayList<ShipmentInfo>();
        Instant lastReceipt = null;
        var dispatchIds = dispatches.stream().map(BatchWarehouseTraceQuery.Dispatch::shipmentId).toList();
        Set<Long> allShipmentIds = new LinkedHashSet<>(dispatchIds);
        for (var s : directShipments) {
            if (s.getId() != null) allShipmentIds.add(s.getId());
        }
        if (!allShipmentIds.isEmpty()) {
            var idList = new ArrayList<>(allShipmentIds);
            Map<Long, Shipment> byId = new LinkedHashMap<>();
            if (!dispatchIds.isEmpty()) {
                shipments.findAllById(dispatchIds).forEach(s -> byId.put(s.getId(), s));
            }
            for (var s : directShipments) {
                if (s.getId() != null) byId.putIfAbsent(s.getId(), s);
            }
            var events = trackingEvents.findByShipmentIdInOrderByEventTimeAsc(idList).stream()
                    .collect(Collectors.groupingBy(e -> e.getShipment().getId()));
            var delivered = receipts.findByShipmentIdIn(idList).stream()
                    .filter(r -> r.getReceivedAt() != null)
                    .collect(Collectors.toMap(r -> r.getShipment().getId(), ShipmentReceipt::getReceivedAt, (a, b) -> b));
            Set<Long> handledShipmentIds = new HashSet<>();
            for (var dispatch : dispatches) {
                var shipment = byId.get(dispatch.shipmentId());
                if (shipment == null) continue;
                handledShipmentIds.add(shipment.getId());
                lastReceipt = appendShipment(
                        shipment,
                        dispatch.quantityKg(),
                        "WAREHOUSE_OUT",
                        dispatch.handedOverAt(),
                        "Bàn giao cho chuyến " + shipment.getShipmentCode(),
                        null,
                        null,
                        dispatch.handedOverAt(),
                        events.getOrDefault(shipment.getId(), List.of()),
                        delivered,
                        shipmentViews,
                        timeline,
                        lastReceipt);
            }
            for (var shipment : directShipments) {
                if (shipment.getId() != null && handledShipmentIds.contains(shipment.getId())) continue;
                if (shipment.getId() != null) handledShipmentIds.add(shipment.getId());
                List<ShipmentTrackingEvent> raw = shipment.getId() == null
                        ? List.of()
                        : events.getOrDefault(shipment.getId(), List.of());
                boolean fromWarehouse = shipment.getOriginWarehouseId() != null;
                boolean toWarehouse = shipment.getDestinationWarehouseId() != null;
                String stage = (fromWarehouse && toWarehouse)
                        ? "TRANSFER"
                        : fromWarehouse ? "WAREHOUSE_OUT" : "DISPATCH";
                String title = (fromWarehouse && toWarehouse)
                        ? "Chuyển kho chuyến " + shipment.getShipmentCode()
                        : fromWarehouse
                                ? "Xuất kho giao chuyến " + shipment.getShipmentCode()
                                : "Khởi hành vận chuyển chuyến " + shipment.getShipmentCode();
                String routeLocation = (shipment.getOrigin() != null && shipment.getDestination() != null && toWarehouse)
                        ? shipment.getOrigin() + " → " + shipment.getDestination()
                        : shipment.getOrigin();
                lastReceipt = appendShipment(
                        shipment,
                        shipment.getPlannedQuantityKg(),
                        stage,
                        shipment.getDispatchTime(),
                        title,
                        routeLocation,
                        shipment.getTemperatureC(),
                        null,
                        raw,
                        delivered,
                        shipmentViews,
                        timeline,
                        lastReceipt);
            }
        }
        timeline.sort(Comparator.comparing(TimelineEvent::timestamp, Comparator.nullsLast(Comparator.naturalOrder())));
        String source = lot != null ? "HARVEST_LOT"
                : legacy != null ? "LEGACY_RECORD"
                : product != null ? "PRODUCT_CATALOG" : "WAREHOUSE_LEDGER";
        String resolvedCode = lot != null ? lot.getCode()
                : legacy != null ? legacy.getBatchCode()
                : product != null && product.getBatchCode() != null ? product.getBatchCode() : code;
        String resolvedName = lot != null ? lot.getProduct()
                : legacy != null ? legacy.getProductName()
                : product != null ? product.getName() : null;
        return new TraceabilityChainResponse(resolvedCode, resolvedName, source, farm, harvest,
                new WarehouseInfo(stops), shipmentViews, lastReceipt == null ? null : new DeliveryInfo(lastReceipt), timeline);
    }

    private Instant appendShipment(
            Shipment shipment,
            BigDecimal quantityKg,
            String outStage,
            Instant outTimestamp,
            String outTitle,
            String outLocation,
            Double outTemperatureC,
            Instant minEventTime,
            List<ShipmentTrackingEvent> rawEvents,
            Map<Long, Instant> delivered,
            List<ShipmentInfo> shipmentViews,
            List<TimelineEvent> timeline,
            Instant lastReceipt) {
        var tracking = rawEvents.stream()
                .filter(e -> e.getEventTime() != null && (minEventTime == null || !e.getEventTime().isBefore(minEventTime)))
                .filter(e -> !DistributorShipmentService.isSampleGps(e.getNote()))
                .map(e -> new TrackingEventInfo(e.getTemperatureC(), e.getHumidityPercent(), e.getStatus(),
                        e.getEventTime()))
                .toList();
        var arrival = shipment.getId() == null
                ? shipment.getActualArrival()
                : delivered.getOrDefault(shipment.getId(), shipment.getActualArrival());
        shipmentViews.add(new ShipmentInfo(shipment.getShipmentCode(), shipment.getStatus(), quantityKg,
                shipment.getDispatchTime(), shipment.getEstimatedArrival(), arrival, tracking));
        if (outTimestamp != null) {
            String qtyLabel = quantityKg != null
                    ? quantityKg.stripTrailingZeros().toPlainString() + " kg"
                    : shipment.getProductSummary();
            timeline.add(new TimelineEvent(outStage, outTitle, qtyLabel, outLocation, outTemperatureC, outTimestamp));
        }
        for (var e : tracking) {
            timeline.add(new TimelineEvent("SHIPPING", "Theo dõi chuyến " + shipment.getShipmentCode(),
                    e.status(), null, e.temperatureC(), e.timestamp()));
        }
        if (arrival != null) {
            timeline.add(new TimelineEvent("DELIVERED", "Chuyến đã giao hàng", shipment.getShipmentCode(),
                    null, null, arrival));
            if (lastReceipt == null || arrival.isAfter(lastReceipt)) lastReceipt = arrival;
        }
        return lastReceipt;
    }

    private Instant dateAtStart(String value) {
        for (var format : List.of(DateTimeFormatter.ISO_LOCAL_DATE, DateTimeFormatter.ofPattern("dd/MM/uuuu"))) {
            try {
                return LocalDate.parse(value, format).atStartOfDay(BUSINESS_ZONE).toInstant();
            } catch (DateTimeParseException ignored) {
                // Preserve unrecognised legacy text without inventing a timestamp.
            }
        }
        return null;
    }
}
