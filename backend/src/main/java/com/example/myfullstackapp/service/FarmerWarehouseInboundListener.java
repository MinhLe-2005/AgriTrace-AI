package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.TraceabilityRecord;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.CompletableFuture;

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

    @Autowired(required = false)
    private EmailService emailService;

    @Autowired(required = false)
    private UserRepository userRepository;

    @Autowired(required = false)
    private FarmerMediaStorageService mediaStorageService;

    @Value("${app.warehouse.farmer-email-override:}")
    private String farmerEmailOverride = "";

    private boolean asyncEmail = true;

    void setAsyncEmail(boolean asyncEmail) {
        this.asyncEmail = asyncEmail;
    }

    void setEmailDependencies(EmailService emailService, UserRepository userRepository, String override) {
        this.emailService = emailService;
        this.userRepository = userRepository;
        this.farmerEmailOverride = override == null ? "" : override;
    }

    void setMediaStorageService(FarmerMediaStorageService mediaStorageService) {
        this.mediaStorageService = mediaStorageService;
    }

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
                        String newReason = summary.defectReason().trim();
                        String prevNote = lot.getDefectNote() == null ? "" : lot.getDefectNote().trim();
                        if (prevNote.isBlank()) {
                            lot.setDefectNote(truncateNote(newReason));
                        } else if (!prevNote.toLowerCase(Locale.ROOT).contains(newReason.toLowerCase(Locale.ROOT))) {
                            lot.setDefectNote(truncateNote(prevNote + " | " + newReason));
                        }
                    }
                    if (hasReceiptDefect && summary.defectEvidenceUrl() != null && !summary.defectEvidenceUrl().isBlank()) {
                        lot.setDefectEvidenceUrl(summary.defectEvidenceUrl().trim());
                    }
                    if (hasReceiptDefect) {
                        lot.setDefectAckStatus("PENDING");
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

                if (hasReceiptDefect && emailService != null) {
                    notifyFarmerDefectByEmail(saved, warehouseName, staffName, summary);
                }
            } catch (Exception ex) {
                log.warn("Không thể đồng bộ trạng thái nhập kho cho lô {}: {}", code, ex.getMessage());
            }
        }
    }

    private void notifyFarmerDefectByEmail(
            HarvestLot lot,
            String warehouseName,
            String staffName,
            WarehouseLotInboundEvent.LotReceiptSummary summary) {
        String recipient = resolveFarmerEmail(lot);
        if (recipient == null || recipient.isBlank()) {
            log.info("Bỏ qua gửi email báo hàng lỗi cho lô {} vì chưa tìm thấy email hợp lệ của Farmer", lot.getCode());
            return;
        }
        String declaredStr = fmtKg(summary.declaredKg());
        String goodStr = fmtKg(summary.totalGoodKg());
        String damagedStr = fmtKg(summary.totalDamagedKg());
        String pct = "0";
        if (summary.declaredKg() != null && summary.declaredKg().signum() > 0 && summary.totalDamagedKg() != null) {
            pct = summary.totalDamagedKg()
                    .multiply(new BigDecimal("100"))
                    .divide(summary.declaredKg(), 1, RoundingMode.HALF_UP)
                    .stripTrailingZeros()
                    .toPlainString();
        }
        final String defectPct = pct;
        String farmerName = lot.getFarmName() != null && !lot.getFarmName().isBlank()
                ? lot.getFarmName()
                : "Chủ vườn";
        String nowStr = LocalDateTime.now().format(TS_FMT);
        String evidenceUrl = summary.defectEvidenceUrl() != null && !summary.defectEvidenceUrl().isBlank()
                ? summary.defectEvidenceUrl().trim()
                : lot.getDefectEvidenceUrl();
        byte[] inlineBytes = null;
        String inlineMime = null;
        if (evidenceUrl != null && evidenceUrl.startsWith("/api/v1/farmer/uploads/") && mediaStorageService != null) {
            try {
                String rawId = evidenceUrl.substring("/api/v1/farmer/uploads/".length()).trim();
                int qIdx = rawId.indexOf('?');
                if (qIdx >= 0) rawId = rawId.substring(0, qIdx);
                var media = mediaStorageService.getMedia(UUID.fromString(rawId)).orElse(null);
                if (media != null && media.getData() != null && media.getData().length > 0) {
                    inlineBytes = media.getData();
                    inlineMime = media.getContentType();
                }
            } catch (Exception ex) {
                log.warn("Không thể tải ảnh bằng chứng {} để nhúng vào email: {}", evidenceUrl, ex.getMessage());
            }
        }
        final byte[] finalEvidenceBytes = inlineBytes;
        final String finalEvidenceMime = inlineMime;
        final String finalEvidenceUrl = evidenceUrl;
        Runnable sendTask = () -> {
            try {
                if (finalEvidenceBytes != null || (finalEvidenceUrl != null && finalEvidenceUrl.startsWith("https://"))) {
                    emailService.sendWarehouseInboundDefectEmail(
                            recipient,
                            farmerName,
                            lot.getCode(),
                            lot.getProduct(),
                            warehouseName,
                            summary.rackSummary(),
                            declaredStr,
                            goodStr,
                            damagedStr,
                            defectPct,
                            summary.defectReason(),
                            staffName,
                            nowStr,
                            finalEvidenceBytes,
                            finalEvidenceMime,
                            finalEvidenceUrl);
                } else {
                    emailService.sendWarehouseInboundDefectEmail(
                            recipient,
                            farmerName,
                            lot.getCode(),
                            lot.getProduct(),
                            warehouseName,
                            summary.rackSummary(),
                            declaredStr,
                            goodStr,
                            damagedStr,
                            defectPct,
                            summary.defectReason(),
                            staffName,
                            nowStr);
                }
            } catch (Exception ex) {
                log.warn("Không thể gửi email báo hàng lỗi lô {} tới {}: {}", lot.getCode(), recipient, ex.getMessage());
            }
        };
        if (asyncEmail) {
            CompletableFuture.runAsync(sendTask);
        } else {
            sendTask.run();
        }
    }

    String resolveFarmerEmail(HarvestLot lot) {
        if (farmerEmailOverride != null && !farmerEmailOverride.isBlank() && farmerEmailOverride.contains("@")) {
            return farmerEmailOverride.trim();
        }
        String ownerId = lot.getOwnerId() == null ? "" : lot.getOwnerId().trim();
        if (ownerId.contains("@")) {
            return ownerId;
        }
        if (userRepository != null) {
            if (ownerId.startsWith("farmer_")) {
                String raw = ownerId.substring("farmer_".length()).trim();
                try {
                    UUID userId = UUID.fromString(raw);
                    Optional<User> byId = userRepository.findById(userId);
                    if (byId.isPresent() && byId.get().getEmail() != null && byId.get().getEmail().contains("@")) {
                        return byId.get().getEmail().trim();
                    }
                } catch (IllegalArgumentException ignored) {
                    // Not a UUID, fall through to named ownerId resolution
                }
            }
            if ("farmer_thieu".equalsIgnoreCase(ownerId)) {
                return userRepository.findByEmailIgnoreCase("nguyenthieuu052@gmail.com")
                        .map(User::getEmail)
                        .orElse("nguyenthieuu052@gmail.com");
            }
            if ("farmer_hung".equalsIgnoreCase(ownerId) || ownerId.isBlank()) {
                for (String candidate : List.of("farmer@agritrace.vn", "hung.farmer@agritrace.vn", "farmer@sportvenue.com")) {
                    Optional<User> u = userRepository.findByEmailIgnoreCase(candidate);
                    if (u.isPresent() && u.get().getEmail() != null) {
                        return u.get().getEmail().trim();
                    }
                }
            }
        }
        return null;
    }

    private static String fmtKg(java.math.BigDecimal value) {
        if (value == null) return "0";
        return value.stripTrailingZeros().toPlainString();
    }

    private static String truncateNote(String value) {
        if (value == null) return null;
        return value.length() <= 500 ? value : value.substring(0, 497) + "...";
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
            String combinedReason = (lot.getDefectNote() != null && !lot.getDefectNote().isBlank())
                    ? lot.getDefectNote().trim()
                    : summary.defectReason();
            String reasonPart = combinedReason != null && !combinedReason.isBlank()
                    ? " Lý do: " + combinedReason + "."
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
