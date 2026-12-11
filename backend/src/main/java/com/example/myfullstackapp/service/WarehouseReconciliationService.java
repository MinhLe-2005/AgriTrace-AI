package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.AlertOpened;
import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.Changed;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;

import lombok.RequiredArgsConstructor;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Dịch vụ đối soát tự động cuối ngày (End-of-Day Reconciliation) cho từng kho:
 * - Đối chiếu tổng biến động sổ cái ({@link StockMovement}) với tổng tồn hiện tại ({@link StockBalance}).
 * - Giải phóng các lượt giữ hàng quá hạn và cảnh báo phiếu DRAFT / giữ hàng bị treo quá 24 giờ.
 */
@Service
@RequiredArgsConstructor
public class WarehouseReconciliationService {
    private static final long STALE_HOURS = 24L;
    private static final String LOGISTICS_PREFIX = "EOD_LOGISTICS:";

    public record ReconciliationReport(
            UUID warehouseId,
            BigDecimal ledgerKg,
            BigDecimal balanceKg,
            BigDecimal diffKg,
            long staleDrafts,
            long staleReservations,
            int expiredReservations) {}

    private final InventoryService inventory;
    private final StockMovementRepository movements;
    private final StockBalanceRepository balances;
    private final WarehouseDocumentRepository documents;
    private final StockReservationRepository reservations;
    private final RiskAlertRepository alerts;
    private final AlertActionRepository actions;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final FarmerWarehouseInventoryService farmerInventory;

    @Transactional
    public ReconciliationReport reconcileWarehouse(UUID warehouseId) {
        inventory.lock(warehouseId, null);
        Instant now = clock.instant();
        Instant cutoff = now.minus(STALE_HOURS, ChronoUnit.HOURS);

        var expired = reservations.findByWarehouseIdAndStatusAndExpiresAtLessThanEqual(
                warehouseId, StockReservation.Status.ACTIVE, now);
        int expiredReservations = expired.size();
        if (expiredReservations > 0) {
            expired.forEach(reservation -> reservation.setStatus(StockReservation.Status.EXPIRED));
            reservations.saveAllAndFlush(expired);
            farmerInventory.syncHarvestLotsForReservations(expired);
        }
        BigDecimal ledgerKg = movements.sumAllDeltaByWarehouse(warehouseId);
        BigDecimal balanceKg = balances.sumQuantityByWarehouse(warehouseId);
        BigDecimal diffKg = ledgerKg.subtract(balanceKg);
        long staleDrafts =
                documents.countByWarehouseIdAndStatusAndCreatedAtBefore(
                        warehouseId, WarehouseDocument.Status.DRAFT, cutoff);
        long staleReservations =
                reservations.countByWarehouseIdAndStatusAndCreatedAtBefore(
                        warehouseId, StockReservation.Status.ACTIVE, cutoff);

        List<RiskAlert> dirtyAlerts = new ArrayList<>();
        List<AlertAction> newActions = new ArrayList<>();
        List<AlertOpened> openedEvents = new ArrayList<>();

        syncAlert(
                warehouseId,
                "EOD_LEDGER_MISMATCH:" + warehouseId,
                "LEDGER_MISMATCH",
                "CRITICAL",
                diffKg.signum() != 0,
                "Lệch đối soát cuối ngày: Sổ cái "
                        + fmtKg(ledgerKg)
                        + " kg vs Tồn hiện tại "
                        + fmtKg(balanceKg)
                        + " kg (chênh "
                        + fmtKg(diffKg)
                        + " kg).",
                now,
                dirtyAlerts,
                newActions,
                openedEvents);

        syncAlert(
                warehouseId,
                "EOD_STALE_DRAFT:" + warehouseId,
                "STALE_DRAFT",
                "MEDIUM",
                staleDrafts > 0,
                "Có "
                        + staleDrafts
                        + " phiếu nháp (DRAFT) tạo quá "
                        + STALE_HOURS
                        + " giờ chưa xác nhận hoặc hủy.",
                now,
                dirtyAlerts,
                newActions,
                openedEvents);

        syncAlert(
                warehouseId,
                "EOD_STALE_RESERVATION:" + warehouseId,
                "STALE_RESERVATION",
                "MEDIUM",
                staleReservations > 0,
                "Có "
                        + staleReservations
                        + " lượt giữ hàng (FEFO) đang ACTIVE quá "
                        + STALE_HOURS
                        + " giờ chưa xuất hoặc giải phóng.",
                now,
                dirtyAlerts,
                newActions,
                openedEvents);

        Map<String, String> discrepancies = new TreeMap<>();
        for (var issue : documents.logisticsDiscrepancies(warehouseId, cutoff)) {
            String reference = issue.getReference();
            String message = switch (issue.getKind()) {
                case "TRANSFER_NO_SHIPMENT" -> "Phiếu chuyển kho " + reference + " đang đi nhưng thiếu mã chuyến.";
                case "TRANSFER_OVERDUE" -> "Phiếu chuyển kho " + reference + " chưa nhận đủ sau 24 giờ.";
                case "SHIPMENT_NO_HANDOVER" -> "Chuyến giao khách " + reference + " thiếu bàn giao từ kho.";
                case "INBOUND_RECEIPT_OVERDUE" -> "Chuyến nhập " + reference + " đã đến kho quá 24 giờ mà chưa nhận đủ.";
                case "WAREHOUSE_DESTINATION_MISMATCH" -> "Điểm đến chuyến " + reference + " khác kho nhận trên chứng từ.";
                default -> throw new IllegalStateException("Unknown logistics discrepancy " + issue.getKind());
            };
            discrepancies.put(LOGISTICS_PREFIX + issue.getKind() + ":" + reference, message);
        }
        for (var entry : discrepancies.entrySet()) {
            syncAlert(warehouseId, entry.getKey(), "LOGISTICS_DISCREPANCY", "MEDIUM", true,
                    entry.getValue(), now, dirtyAlerts, newActions, openedEvents);
        }
        for (var alert : alerts.findByWarehouseIdAndFingerprintStartingWithAndStatusNot(
                warehouseId, LOGISTICS_PREFIX, "RESOLVED")) {
            if (!discrepancies.containsKey(alert.getFingerprint())) {
                alert.setStatus("RESOLVED");
                alert.setUpdatedAt(now);
                dirtyAlerts.add(alert);
                newActions.add(action(alert.getId(), "RESOLVED", "Chứng từ và vận chuyển đã khớp."));
            }
        }

        if (!dirtyAlerts.isEmpty()) alerts.saveAllAndFlush(dirtyAlerts);
        if (!newActions.isEmpty()) actions.saveAll(newActions);
        for (var opened : openedEvents) events.publishEvent(opened);
        if (!dirtyAlerts.isEmpty() || expiredReservations > 0) {
            events.publishEvent(new Changed(warehouseId, "ALERTS"));
        }
        if (expiredReservations > 0) {
            events.publishEvent(new Changed(warehouseId, "RESERVATION_RELEASED"));
        }

        return new ReconciliationReport(
                warehouseId,
                ledgerKg,
                balanceKg,
                diffKg,
                staleDrafts,
                staleReservations,
                expiredReservations);
    }

    /**
     * Fast periodic check for arrived-but-short inbound shipments and transfer/handover mismatches
     * so warehouse operators receive alerts within minutes instead of waiting for 23:30 EOD.
     */
    @Transactional
    public void refreshLogisticsAlerts(UUID warehouseId) {
        inventory.lock(warehouseId, null);
        Instant now = clock.instant();
        Instant fastCutoff = now.minus(30, ChronoUnit.MINUTES);
        List<RiskAlert> dirtyAlerts = new ArrayList<>();
        List<AlertAction> newActions = new ArrayList<>();
        List<AlertOpened> openedEvents = new ArrayList<>();

        Map<String, String> discrepancies = new TreeMap<>();
        for (var issue : documents.logisticsDiscrepancies(warehouseId, fastCutoff)) {
            String reference = issue.getReference();
            String message = switch (issue.getKind()) {
                case "TRANSFER_NO_SHIPMENT" -> "Phiếu chuyển kho " + reference + " đang đi nhưng thiếu mã chuyến.";
                case "TRANSFER_OVERDUE" -> "Phiếu chuyển kho " + reference + " chưa nhận đủ sau 30 phút.";
                case "SHIPMENT_NO_HANDOVER" -> "Chuyến giao khách " + reference + " thiếu bàn giao từ kho.";
                case "INBOUND_RECEIPT_OVERDUE" -> "Chuyến nhập " + reference + " đã đến kho nhưng vẫn còn thiếu hàng so với kế hoạch.";
                case "WAREHOUSE_DESTINATION_MISMATCH" -> "Điểm đến chuyến " + reference + " khác kho nhận trên chứng từ.";
                default -> throw new IllegalStateException("Unknown logistics discrepancy " + issue.getKind());
            };
            discrepancies.put(LOGISTICS_PREFIX + issue.getKind() + ":" + reference, message);
        }
        for (var entry : discrepancies.entrySet()) {
            String type = entry.getKey().contains("INBOUND_RECEIPT_OVERDUE")
                    ? "SHORTAGE_ALERT"
                    : "LOGISTICS_DISCREPANCY";
            String severity = "SHORTAGE_ALERT".equals(type) ? "HIGH" : "MEDIUM";
            syncAlert(warehouseId, entry.getKey(), type, severity, true,
                    entry.getValue(), now, dirtyAlerts, newActions, openedEvents);
        }
        for (var alert : alerts.findByWarehouseIdAndFingerprintStartingWithAndStatusNot(
                warehouseId, LOGISTICS_PREFIX, "RESOLVED")) {
            if (!discrepancies.containsKey(alert.getFingerprint())) {
                alert.setStatus("RESOLVED");
                alert.setUpdatedAt(now);
                dirtyAlerts.add(alert);
                newActions.add(action(alert.getId(), "RESOLVED", "Chứng từ và vận chuyển đã khớp."));
            }
        }
        if (!dirtyAlerts.isEmpty()) {
            alerts.saveAllAndFlush(dirtyAlerts);
            if (!newActions.isEmpty()) actions.saveAll(newActions);
            for (var opened : openedEvents) events.publishEvent(opened);
            events.publishEvent(new Changed(warehouseId, "ALERTS"));
        }
    }

    private void syncAlert(
            UUID warehouseId,
            String fingerprint,
            String type,
            String severity,
            boolean active,
            String message,
            Instant now,
            List<RiskAlert> dirtyAlerts,
            List<AlertAction> newActions,
            List<AlertOpened> openedEvents) {
        var existing = alerts.findByWarehouseIdAndFingerprint(warehouseId, fingerprint);
        if (active) {
            if (existing.isEmpty()) {
                var alert = new RiskAlert();
                alert.setWarehouseId(warehouseId);
                alert.setFingerprint(fingerprint);
                alert.setType(type);
                alert.setSeverity(severity);
                alert.setMessage(message);
                alert.setStatus("OPEN");
                alert.setUpdatedAt(now);
                dirtyAlerts.add(alert);
                newActions.add(action(alert.getId(), "OPEN", message));
                openedEvents.add(
                        new AlertOpened(
                                UUID.randomUUID(), warehouseId, alert.getId(), severity, message));
            } else {
                var alert = existing.get();
                boolean reopened = "RESOLVED".equals(alert.getStatus());
                if (reopened || !message.equals(alert.getMessage())) {
                    if (reopened) alert.setStatus("OPEN");
                    alert.setSeverity(severity);
                    alert.setMessage(message);
                    alert.setUpdatedAt(now);
                    dirtyAlerts.add(alert);
                    if (reopened) {
                        newActions.add(action(alert.getId(), "OPEN", message));
                        openedEvents.add(
                                new AlertOpened(
                                        UUID.randomUUID(),
                                        warehouseId,
                                        alert.getId(),
                                        severity,
                                        message));
                    }
                }
            }
        } else if (existing.isPresent() && !"RESOLVED".equals(existing.get().getStatus())) {
            var alert = existing.get();
            alert.setStatus("RESOLVED");
            alert.setUpdatedAt(now);
            dirtyAlerts.add(alert);
            newActions.add(action(alert.getId(), "RESOLVED", "Đối soát cuối ngày đạt chuẩn"));
        }
    }

    private AlertAction action(UUID alertId, String status, String note) {
        var action = new AlertAction();
        action.setAlertId(alertId);
        action.setStatus(status);
        action.setNote(note);
        action.setActor("SYSTEM_EOD");
        return action;
    }

    private String fmtKg(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString().replace('.', ',');
    }
}
