package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.TraceabilityRecord;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Syncs confirmed warehouse inbound receipts back to Farmer harvest lots,
 * QR traceability timelines, and live SSE subscribers.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class FarmerWarehouseInboundListener {

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private final HarvestLotRepository harvestLotRepository;
    private final TraceabilityRecordRepository traceabilityRecordRepository;
    private final FarmerBatchEventStream batchEventStream;
    private final ObjectMapper objectMapper;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onWarehouseInboundConfirmed(WarehouseLotInboundEvent event) {
        if (event == null || event.lotCodes() == null || event.lotCodes().isEmpty()) {
            return;
        }
        String warehouseName = event.warehouseName() != null && !event.warehouseName().isBlank()
                ? event.warehouseName().trim()
                : "Kho Lạnh Trung Tâm AgriTrace";
        String staffName = event.actor() != null && !event.actor().isBlank()
                ? event.actor().trim()
                : "Thủ kho hệ thống";

        Map<String, WarehouseLotInboundEvent.LotReceiptSummary> summaryByCode = new HashMap<>();
        if (event.lotSummaries() != null) {
            for (var s : event.lotSummaries()) {
                if (s != null && s.lotCode() != null) {
                    summaryByCode.put(s.lotCode().trim().toUpperCase(Locale.ROOT), s);
                }
            }
        }

        for (String code : event.lotCodes()) {
            try {
                Optional<HarvestLot> lotOpt = harvestLotRepository.findByCodeIgnoreCase(code.trim());
                if (lotOpt.isEmpty()) {
                    continue;
                }
                HarvestLot lot = lotOpt.get();
                var summary = summaryByCode.get(code.trim().toUpperCase(Locale.ROOT));
                boolean complete = summary != null
                        ? summary.fullyAccounted()
                        : event.fullyReceivedLotCodes().contains(code);
                boolean hasReceiptDefect = summary != null
                        && summary.receiptDamagedKg() != null
                        && summary.receiptDamagedKg().signum() > 0;
                boolean hasTotalDefect = summary != null
                        && summary.totalDamagedKg() != null
                        && summary.totalDamagedKg().signum() > 0;

                if (summary != null) {
                    if (summary.totalGoodKg() != null) {
                        lot.setReceivedGoodKg(summary.totalGoodKg().doubleValue());
                    }
                    if (summary.totalDamagedKg() != null) {
                        lot.setDamagedKg(summary.totalDamagedKg().doubleValue());
                    }
                    if (hasReceiptDefect && summary.defectReason() != null && !summary.defectReason().isBlank()) {
                        lot.setDefectNote(summary.defectReason().trim());
                    }
                }
                lot.setTransportStatus(
                        complete
                                ? (hasTotalDefect ? "Đã nhập kho (có hàng lỗi)" : "Đã nhập kho đích")
                                : "Đã nhập một phần");
                lot.setTransportDestination(warehouseName);
                HarvestLot saved = harvestLotRepository.save(lot);

                appendInboundTimeline(saved, warehouseName, staffName, complete, summary);

                String sseAction = hasReceiptDefect ? "WAREHOUSE_INBOUND_DEFECT" : "WAREHOUSE_INBOUND";
                String sseMessage;
                if (hasReceiptDefect) {
                    String reasonPart = summary.defectReason() != null && !summary.defectReason().isBlank()
                            ? " · Lý do: " + summary.defectReason()
                            : "";
                    sseMessage = String.format(
                            "Kho %s kiểm nhận lô %s: đạt %s/%s kg, phát hiện %s kg bị hư hỏng/lỗi%s",
                            warehouseName,
                            saved.getCode(),
                            fmtKg(summary.totalGoodKg()),
                            fmtKg(summary.declaredKg()),
                            fmtKg(summary.receiptDamagedKg()),
                            reasonPart);
                } else if (summary != null) {
                    sseMessage = String.format(
                            "Thủ kho %s đã xác nhận nhập %s/%s kg tại %s",
                            staffName,
                            fmtKg(summary.totalGoodKg()),
                            fmtKg(summary.declaredKg()),
                            warehouseName);
                } else {
                    sseMessage = "Thủ kho " + staffName + " đã xác nhận nhập kho tại " + warehouseName;
                }

                batchEventStream.broadcastBatchChanged(
                        saved,
                        sseAction,
                        sseMessage,
                        "WAREHOUSE"
                );
            } catch (Exception ex) {
                log.warn("Không thể đồng bộ trạng thái nhập kho cho lô {}: {}", code, ex.getMessage());
            }
        }
    }

    private static String fmtKg(java.math.BigDecimal value) {
        if (value == null) return "0";
        return value.stripTrailingZeros().toPlainString();
    }

    private void appendInboundTimeline(
            HarvestLot lot,
            String warehouseName,
            String staffName,
            boolean complete,
            WarehouseLotInboundEvent.LotReceiptSummary summary) {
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

        boolean hasTotalDefect = summary != null
                && summary.totalDamagedKg() != null
                && summary.totalDamagedKg().signum() > 0;
        Map<String, String> entry = new LinkedHashMap<>();
        entry.put("stage", "Nhập kho đích");
        entry.put("time", LocalDateTime.now().format(TS_FMT));
        entry.put(
                "badge",
                complete
                        ? (hasTotalDefect ? "Đã nhập kho (có hàng lỗi)" : "Đã nhập kho đích")
                        : "Đã nhập một phần");
        if (summary != null && hasTotalDefect) {
            String rackPart = summary.rackSummary() != null && !summary.rackSummary().isBlank()
                    ? " (" + summary.rackSummary() + ")"
                    : "";
            String reasonPart = summary.defectReason() != null && !summary.defectReason().isBlank()
                    ? " Lý do: " + summary.defectReason() + "."
                    : "";
            entry.put(
                    "note",
                    String.format(
                            "Thủ kho %s kiểm nhận tại %s%s: đạt %s/%s kg, loại bỏ %s kg bị hư hỏng/lỗi.%s",
                            staffName,
                            warehouseName,
                            rackPart,
                            fmtKg(summary.totalGoodKg()),
                            fmtKg(summary.declaredKg()),
                            fmtKg(summary.totalDamagedKg()),
                            reasonPart));
        } else if (summary != null) {
            String rackPart = summary.rackSummary() != null && !summary.rackSummary().isBlank()
                    ? " (" + summary.rackSummary() + ")"
                    : "";
            entry.put(
                    "note",
                    String.format(
                            "Thủ kho %s đã xác nhận nhập %s/%s kg tại %s%s.",
                            staffName,
                            fmtKg(summary.totalGoodKg()),
                            fmtKg(summary.declaredKg()),
                            warehouseName,
                            rackPart));
        } else {
            entry.put(
                    "note",
                    String.format(
                            "Thủ kho %s đã xác nhận %s tại %s.",
                            staffName, complete ? "nhập đủ lô" : "nhập một phần lô", warehouseName));
        }
        int existingIdx = -1;
        for (int i = 0; i < timeline.size(); i++) {
            Map<String, String> prev = timeline.get(i);
            if ("Nhập kho đích".equals(prev.get("stage"))
                    && prev.get("note") != null
                    && prev.get("note").contains(warehouseName)) {
                existingIdx = i;
                break;
            }
        }
        if (existingIdx >= 0) {
            timeline.set(existingIdx, entry);
        } else {
            timeline.add(entry);
        }

        try {
            record.setTimelineJson(objectMapper.writeValueAsString(timeline));
            traceabilityRecordRepository.save(record);
        } catch (Exception ex) {
            log.warn("Không thể ghi timeline nhập kho cho lô {}: {}", lot.getCode(), ex.getMessage());
        }
    }
}
