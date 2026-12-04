package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.ShipmentTrackingEvent;
import com.example.myfullstackapp.entity.TraceabilityRecord;
import com.example.myfullstackapp.event.DistributorShipmentChanged;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.ShipmentTrackingEventRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Syncs Distributor shipment updates and Warehouse OUTBOUND/TRANSFER/HANDOVER events
 * into Farmer harvest lots, traceability timelines, and live SSE streams.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class FarmerLogisticsSyncListener {

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private final HarvestLotRepository harvestLotRepository;
    private final TraceabilityRecordRepository traceabilityRecordRepository;
    private final ShipmentRepository shipmentRepository;
    private final ShipmentTrackingEventRepository trackingEventRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final FarmerBatchEventStream batchEventStream;
    private final ObjectMapper objectMapper;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onDistributorLotSync(DistributorLotSyncEvent event) {
        if (event == null || event.lotCode() == null || event.lotCode().isBlank()) {
            return;
        }
        String lotCode = event.lotCode().trim();
        Optional<HarvestLot> lotOpt = harvestLotRepository.findByCodeIgnoreCase(lotCode);
        if (lotOpt.isEmpty()) {
            return;
        }

        HarvestLot lot = lotOpt.get();
        String status = event.status() == null ? "" : event.status().trim().toUpperCase(Locale.ROOT);
        String dest = nonBlank(event.destination(), lot.getTransportDestination(), "Kho phân phối");
        String driver = nonBlank(event.driverName(), event.actor(), "Tài xế vận chuyển");
        String vehicle = nonBlank(event.vehicleNumber(), null, null);
        String origin = nonBlank(event.origin(), null, null);

        boolean transportUpdated = false;
        switch (status) {
            case "IN_TRANSIT" -> {
                lot.setTransportStatus("Đang vận chuyển");
                lot.setTransportDestination(dest);
                transportUpdated = true;
            }
            case "DELIVERED", "RECEIVED" -> {
                lot.setTransportStatus("Đã nhập kho đích");
                lot.setTransportDestination(dest);
                transportUpdated = true;
            }
            case "CANCELLED" -> {
                if ("Đang vận chuyển".equalsIgnoreCase(lot.getTransportStatus())) {
                    lot.setTransportStatus("Chưa vận chuyển");
                    transportUpdated = true;
                }
            }
            default -> {
                if (lot.getTransportDestination() == null || lot.getTransportDestination().isBlank()) {
                    lot.setTransportDestination(dest);
                    transportUpdated = true;
                }
            }
        }

        HarvestLot saved = transportUpdated ? harvestLotRepository.save(lot) : lot;

        String stage;
        String badge;
        String actionType;
        switch (status) {
            case "PREPARING" -> {
                stage = "Điều phối vận chuyển";
                badge = "Chuẩn bị xe lạnh";
                actionType = "DISTRIBUTOR_PREPARING";
            }
            case "IN_TRANSIT" -> {
                stage = "Vận chuyển chuỗi lạnh";
                badge = "Đang vận chuyển";
                actionType = "DISTRIBUTOR_PICKUP";
            }
            case "DELAYED" -> {
                stage = "Cảnh báo chậm tiến độ vận chuyển";
                badge = "Chậm tiến độ";
                actionType = "DISTRIBUTOR_DELAYED";
            }
            case "INCIDENT" -> {
                stage = "Cảnh báo sự cố vận chuyển";
                badge = "Sự cố vận chuyển";
                actionType = "DISTRIBUTOR_INCIDENT";
            }
            case "DELIVERED" -> {
                stage = "Đã giao đến điểm nhận";
                badge = "Đã giao hàng";
                actionType = "DISTRIBUTOR_DELIVERED";
            }
            case "RECEIVED" -> {
                stage = "Xác nhận bàn giao QR";
                badge = "Đã bàn giao QR";
                actionType = "DISTRIBUTOR_RECEIVED";
            }
            case "CANCELLED" -> {
                stage = "Hủy chuyến vận chuyển";
                badge = "Đã hủy chuyến";
                actionType = "DISTRIBUTOR_CANCELLED";
            }
            default -> {
                stage = "Cập nhật hành trình vận chuyển";
                badge = status.isBlank() ? "Đang theo dõi" : status;
                actionType = "DISTRIBUTOR_TRACKING";
            }
        }

        StringBuilder note = new StringBuilder();
        if (event.shipmentCode() != null && !event.shipmentCode().isBlank()) {
            note.append("Chuyến ").append(event.shipmentCode().trim());
        } else {
            note.append("Vận chuyển lô ").append(saved.getCode());
        }
        note.append(" • Tài xế: ").append(driver);
        if (vehicle != null) {
            note.append(" (Xe ").append(vehicle).append(")");
        }
        if (origin != null) {
            note.append(" • Tuyến: ").append(origin).append(" → ").append(dest);
        } else {
            note.append(" • Điểm đến: ").append(dest);
        }
        if (event.location() != null && !event.location().isBlank()) {
            note.append(" • Vị trí: ").append(event.location().trim());
        }
        if (event.temperatureC() != null) {
            note.append(" • Nhiệt độ: ").append(String.format(Locale.US, "%.1f°C", event.temperatureC()));
        }
        if (event.humidityPercent() != null) {
            note.append(" • Độ ẩm: ").append(Math.round(event.humidityPercent())).append("%");
        }
        if (event.note() != null && !event.note().isBlank()) {
            note.append(" • ").append(event.note().trim());
        }

        appendTimelineEntry(saved, stage, badge, note.toString(), driver);
        batchEventStream.broadcastBatchChanged(saved, actionType, note.toString(), "DISTRIBUTOR");
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onWarehouseLotLifecycle(WarehouseLotLifecycleEvent event) {
        if (event == null || event.lotCodes() == null || event.lotCodes().isEmpty()) {
            return;
        }
        String warehouseName = nonBlank(event.warehouseName(), null, "Kho AgriTrace");
        String targetName = nonBlank(event.targetWarehouseName(), null, null);
        String staffName = nonBlank(event.actor(), null, "Thủ kho hệ thống");
        String type = event.eventType() == null ? "" : event.eventType().trim().toUpperCase(Locale.ROOT);

        for (String code : event.lotCodes()) {
            if (code == null || code.isBlank()) continue;
            try {
                Optional<HarvestLot> lotOpt = harvestLotRepository.findByCodeIgnoreCase(code.trim());
                if (lotOpt.isEmpty()) continue;
                HarvestLot lot = lotOpt.get();

                String stage;
                String badge;
                String note;
                String actionType;
                switch (type) {
                    case "OUTBOUND" -> {
                        stage = "Xuất kho phân phối";
                        badge = "Đã xuất kho";
                        note = String.format("Thủ kho %s đã xác nhận xuất kho tại %s.", staffName, warehouseName);
                        actionType = "WAREHOUSE_OUTBOUND";
                    }
                    case "TRANSFER" -> {
                        stage = "Điều chuyển kho";
                        badge = targetName != null ? "Chuyển đến " + targetName : "Đã điều chuyển";
                        note = targetName != null
                                ? String.format("Thủ kho %s xác nhận điều chuyển từ %s đến %s.", staffName, warehouseName, targetName)
                                : String.format("Thủ kho %s xác nhận điều chuyển nội bộ tại %s.", staffName, warehouseName);
                        actionType = "WAREHOUSE_TRANSFER";
                    }
                    case "HANDOVER" -> {
                        stage = "Bàn giao kho - vận chuyển";
                        badge = "Đã bàn giao";
                        String ref = nonBlank(event.reference(), null, "N/A");
                        note = String.format("Thủ kho %s tại %s đã bàn giao cho đơn vị vận chuyển (Mã tham chiếu: %s).",
                                staffName, warehouseName, ref);
                        actionType = "WAREHOUSE_HANDOVER";
                    }
                    default -> {
                        continue;
                    }
                }

                appendTimelineEntry(lot, stage, badge, note, staffName);
                batchEventStream.broadcastBatchChanged(lot, actionType, note, "WAREHOUSE");
            } catch (Exception ex) {
                log.warn("Không thể đồng bộ sự kiện kho {} cho lô {}: {}", type, code, ex.getMessage());
            }
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onWarehouseInboundCompleteDistributorShipments(WarehouseLotInboundEvent event) {
        if (event == null || event.lotCodes() == null || event.lotCodes().isEmpty()) {
            return;
        }
        String warehouseName = nonBlank(event.warehouseName(), null, "Kho phân phối AgriTrace");
        String staffName = nonBlank(event.actor(), null, "Thủ kho hệ thống");
        Instant now = Instant.now();

        for (String code : event.lotCodes()) {
            if (code == null || code.isBlank()) continue;
            try {
                List<Shipment> shipments = shipmentRepository.findByLotCodeIgnoreCaseOrderByCreatedAtAsc(code.trim());
                for (Shipment shipment : shipments) {
                    boolean isLotToWarehouse = shipment.getOrderCodes() == null || shipment.getOrderCodes().isBlank();
                    String st = shipment.getStatus() == null ? "" : shipment.getStatus().toUpperCase(Locale.ROOT);
                    if (!isLotToWarehouse || (!"PREPARING".equals(st) && !"IN_TRANSIT".equals(st) && !"DELIVERED".equals(st))) {
                        continue;
                    }
                    shipment.setStatus("RECEIVED");
                    if (shipment.getActualArrival() == null) {
                        shipment.setActualArrival(now);
                    }
                    shipmentRepository.save(shipment);
                    trackingEventRepository.save(ShipmentTrackingEvent.builder()
                            .shipment(shipment)
                            .location(warehouseName)
                            .temperatureC(shipment.getTemperatureC())
                            .status("RECEIVED")
                            .note("Thủ kho " + staffName + " đã xác nhận nhập kho lô " + code.trim() + ".")
                            .eventTime(now)
                            .build());
                    eventPublisher.publishEvent(new DistributorShipmentChanged(
                            shipment.getShipmentCode(),
                            shipment.getDistributorEmail(),
                            now
                    ));
                }
            } catch (Exception ex) {
                log.warn("Không thể chốt chuyến hàng Distributor sau khi nhập kho lô {}: {}", code, ex.getMessage());
            }
        }
    }

    private void appendTimelineEntry(HarvestLot lot, String stage, String badge, String note, String operator) {
        TraceabilityRecord record = traceabilityRecordRepository
                .findByBatchCodeIgnoreCase(lot.getCode())
                .orElseGet(() -> TraceabilityRecord.builder()
                        .batchCode(lot.getCode())
                        .productName(lot.getProduct())
                        .farmName(lot.getFarmName())
                        .harvestDate(lot.getHarvestDate())
                        .certType(lot.getCert())
                        .timelineJson("[]")
                        .build());

        List<Map<String, String>> timeline = new ArrayList<>();
        if (record.getTimelineJson() != null && !record.getTimelineJson().isBlank()) {
            try {
                timeline = objectMapper.readValue(
                        record.getTimelineJson(),
                        new TypeReference<List<Map<String, String>>>() {}
                );
            } catch (Exception ignored) {
                timeline = new ArrayList<>();
            }
        }

        Map<String, String> entry = new LinkedHashMap<>();
        entry.put("stage", stage);
        entry.put("time", LocalDateTime.now().format(TS_FMT));
        entry.put("badge", badge);
        entry.put("note", note);
        if (operator != null && !operator.isBlank()) {
            entry.put("operator", operator);
        }
        timeline.add(entry);

        try {
            record.setTimelineJson(objectMapper.writeValueAsString(timeline));
            traceabilityRecordRepository.save(record);
        } catch (Exception ex) {
            log.warn("Không thể ghi timeline hậu cần cho lô {}: {}", lot.getCode(), ex.getMessage());
        }
    }

    private static String nonBlank(String primary, String secondary, String fallback) {
        if (primary != null && !primary.isBlank()) return primary.trim();
        if (secondary != null && !secondary.isBlank()) return secondary.trim();
        return fallback;
    }
}
