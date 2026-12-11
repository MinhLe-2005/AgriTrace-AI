package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.*;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;

import lombok.RequiredArgsConstructor;

import org.springframework.data.domain.PageRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
@RequiredArgsConstructor
public class WarehouseMonitoringEvaluator {
    private final InventoryService inventory;
    private final WarehouseMonitoringSettingsRepository settings;
    private final WarehouseSensorDeviceRepository devices;
    private final WarehouseSensorReadingRepository readings;
    private final WarehouseMonitoringRuleRepository rules;
    private final StockBalanceRepository balances;
    private final WarehouseLotQuery lots;
    private final RiskAlertRepository alerts;
    private final WarehouseMonitoringAlerts alertOperations;
    private final Clock clock;

    @Autowired(required = false)
    private WarehouseZoneRepository zones;

    @Autowired(required = false)
    private StorageLocationRepository locations;

    @Autowired(required = false)
    private WarehouseAdvisoryLockService advisoryLocks;

    void setZoneCollaborators(
            WarehouseZoneRepository zones, StorageLocationRepository locations) {
        this.zones = zones;
        this.locations = locations;
    }

    @Transactional
    public void evaluateWarehouse(UUID warehouseId) {
        if (advisoryLocks != null && !advisoryLocks.tryLockTransaction("wh_monitor", warehouseId)) {
            return;
        }
        if (!inventory.requireWarehouse(warehouseId).isActive()) return;
        var now = clock.instant();
        int gap =
                settings.findById(warehouseId)
                        .map(WarehouseMonitoringSettings::getMaxGapSeconds)
                        .orElse(120);
        var active =
                devices.findByWarehouseIdOrderByCreatedAtAsc(warehouseId).stream()
                        .filter(WarehouseSensorDevice::isActive)
                        .toList();
        var definitions =
                rules.findByWarehouseIdOrderByUpdatedAtDesc(warehouseId).stream()
                        .filter(WarehouseMonitoringRule::isEnabled)
                        .toList();
        var deviceIds = active.stream().map(WarehouseSensorDevice::getId).toList();
        Map<UUID, WarehouseSensorReading> latestByDevice = new HashMap<>();
        if (!deviceIds.isEmpty()) {
            for (var r : readings.findLatestForDevices(deviceIds)) {
                latestByDevice.putIfAbsent(r.getDeviceId(), r);
            }
        }
        for (var device : active) {
            var latest = latestByDevice.get(device.getId());
            boolean fresh =
                    latest != null
                            && !latest.getRecordedAt().isBefore(now.minusSeconds(gap))
                            && !latest.getRecordedAt().isAfter(now);
            String offline = "SENSOR_OFFLINE:" + device.getId();
            if (!fresh && !device.getCreatedAt().isAfter(now.minusSeconds(gap))) {
                alertOperations.raise(
                        warehouseId,
                        offline,
                        "SENSOR_OFFLINE",
                        "HIGH",
                        (device.isSimulated() ? "[GIẢ LẬP] " : "")
                                + device.getName()
                                + ": không có số đo mới trong "
                                + gap
                                + " giây",
                        device.getLocationId(),
                        null,
                        device.getId(),
                        null);
            } else if (fresh)
                alertOperations.resolveFingerprint(warehouseId, offline, "Đã nhận được số đo mới");
        }
        int maxMinutes =
                definitions.stream()
                        .mapToInt(r -> Math.max(r.getDurationMinutes(), r.getRecoveryMinutes()))
                        .max()
                        .orElse(0);
        boolean needsDeviceHistory =
                !deviceIds.isEmpty()
                        && definitions.stream()
                                .anyMatch(
                                        r ->
                                                r.getKind() != RuleKind.NEAR_EXPIRY_HIGH_STOCK
                                                        && r.getKind()
                                                                != RuleKind
                                                                        .SHELF_LIFE_LOW_HIGH_STOCK);
        Map<UUID, List<WarehouseSensorReading>> history = new HashMap<>();
        if (needsDeviceHistory) {
            for (var sample :
                    readings.findByDeviceIdInAndRecordedAtBetweenOrderByRecordedAtAscReceivedAtAsc(
                            deviceIds, now.minusSeconds(maxMinutes * 60L + gap), now)) {
                history.computeIfAbsent(sample.getDeviceId(), ignored -> new ArrayList<>())
                        .add(sample);
            }
        }
        Map<UUID, WarehouseZone> activeZoneById = new HashMap<>();
        if (zones != null) {
            for (var z : zones.findByWarehouseIdOrderByCodeAsc(warehouseId)) {
                if (z.isActive()) activeZoneById.put(z.getId(), z);
            }
        }
        Map<UUID, UUID> locationZoneId = new HashMap<>();
        if (locations != null) {
            for (var loc : locations.findByWarehouseIdOrderByCodeAsc(warehouseId)) {
                if (loc.getZone() != null) {
                    locationZoneId.put(loc.getId(), loc.getZone().getId());
                }
            }
        }
        for (var rule : definitions) {
            if (rule.getKind() == RuleKind.NEAR_EXPIRY_HIGH_STOCK
                    || rule.getKind() == RuleKind.SHELF_LIFE_LOW_HIGH_STOCK) {
                evaluateStock(warehouseId, rule, locationZoneId);
                continue;
            }
            for (var device : active) {
                UUID deviceZoneId = effectiveZoneId(device, locationZoneId);
                if (!ruleAppliesToDevice(rule, device, deviceZoneId)) continue;
                var samples = history.getOrDefault(device.getId(), List.of());
                if (samples.isEmpty()
                        || samples.getLast().getRecordedAt().isBefore(now.minusSeconds(gap)))
                    continue;
                String fingerprint = "RULE:" + rule.getId() + ":DEVICE:" + device.getId();
                boolean violation = violates(rule, samples.getLast());
                int minutes = violation ? rule.getDurationMinutes() : rule.getRecoveryMinutes();
                if (!continuous(rule, samples, violation, minutes, gap, now)) continue;
                if (violation) {
                    var last = samples.getLast();
                    boolean temperature =
                            rule.getKind() == RuleKind.TEMPERATURE_HIGH
                                    || rule.getKind() == RuleKind.TEMPERATURE_LOW;
                    String value = plain(temperature ? last.getTemperature() : last.getHumidity());
                    String message =
                            (device.isSimulated() ? "[GIẢ LẬP] " : "")
                                    + rule.getName()
                                    + " · "
                                    + device.getName()
                                    + ": "
                                    + value
                                    + (temperature ? " °C" : " %")
                                    + ", đủ điều kiện liên tục "
                                    + minutes
                                    + " phút. Cần kiểm tra chất lượng lô liên quan.";
                    alertOperations.raise(
                            warehouseId,
                            fingerprint,
                            rule.getKind().name(),
                            rule.getSeverity(),
                            message,
                            device.getLocationId(),
                            rule.getId(),
                            device.getId(),
                            null);
                } else
                    alertOperations.resolveFingerprint(
                            warehouseId,
                            fingerprint,
                            "Số đo đã ổn định trong khoảng phục hồi của quy tắc");
            }
        }
        evaluateZoneDefaultThresholds(
                warehouseId, active, definitions, latestByDevice, activeZoneById, locationZoneId, gap, now);
    }

    private UUID effectiveZoneId(WarehouseSensorDevice device, Map<UUID, UUID> locationZoneId) {
        if (device.getZoneId() != null) return device.getZoneId();
        if (device.getLocationId() != null) return locationZoneId.get(device.getLocationId());
        return null;
    }

    private boolean ruleAppliesToDevice(
            WarehouseMonitoringRule rule, WarehouseSensorDevice device, UUID deviceZoneId) {
        if (rule.getLocationId() != null) {
            return rule.getLocationId().equals(device.getLocationId());
        }
        if (rule.getZoneId() != null) {
            return rule.getZoneId().equals(deviceZoneId);
        }
        return true;
    }

    /**
     * Enforce each active zone's temperature/humidity band automatically whenever a device belongs
     * to that zone (directly or through its rack) and no explicit rule covers that metric yet.
     */
    private void evaluateZoneDefaultThresholds(
            UUID warehouseId,
            List<WarehouseSensorDevice> activeDevices,
            List<WarehouseMonitoringRule> activeRules,
            Map<UUID, WarehouseSensorReading> latestByDevice,
            Map<UUID, WarehouseZone> activeZoneById,
            Map<UUID, UUID> locationZoneId,
            int gap,
            Instant now) {
        if (activeZoneById.isEmpty() || activeDevices.isEmpty()) return;
        for (var device : activeDevices) {
            UUID zoneId = effectiveZoneId(device, locationZoneId);
            if (zoneId == null) continue;
            WarehouseZone zone = activeZoneById.get(zoneId);
            if (zone == null) continue;
            var latest = latestByDevice.get(device.getId());
            boolean fresh =
                    latest != null
                            && !latest.getRecordedAt().isBefore(now.minusSeconds(gap))
                            && !latest.getRecordedAt().isAfter(now);
            if (!fresh) continue;

            evaluateZoneMetric(
                    warehouseId,
                    device,
                    zone,
                    activeRules,
                    RuleKind.TEMPERATURE_HIGH,
                    latest.getTemperature().compareTo(zone.getTempMaxC()) > 0,
                    latest.getTemperature(),
                    zone.getTempMaxC(),
                    true);
            evaluateZoneMetric(
                    warehouseId,
                    device,
                    zone,
                    activeRules,
                    RuleKind.TEMPERATURE_LOW,
                    latest.getTemperature().compareTo(zone.getTempMinC()) < 0,
                    latest.getTemperature(),
                    zone.getTempMinC(),
                    true);
            evaluateZoneMetric(
                    warehouseId,
                    device,
                    zone,
                    activeRules,
                    RuleKind.HUMIDITY_HIGH,
                    latest.getHumidity().compareTo(zone.getHumidityMax()) > 0,
                    latest.getHumidity(),
                    zone.getHumidityMax(),
                    false);
            evaluateZoneMetric(
                    warehouseId,
                    device,
                    zone,
                    activeRules,
                    RuleKind.HUMIDITY_LOW,
                    latest.getHumidity().compareTo(zone.getHumidityMin()) < 0,
                    latest.getHumidity(),
                    zone.getHumidityMin(),
                    false);
        }
    }

    private void evaluateZoneMetric(
            UUID warehouseId,
            WarehouseSensorDevice device,
            WarehouseZone zone,
            List<WarehouseMonitoringRule> activeRules,
            RuleKind kind,
            boolean violated,
            BigDecimal actual,
            BigDecimal bound,
            boolean temperature) {
        String fingerprint = "ZONE:" + zone.getId() + ":" + kind.name() + ":DEVICE:" + device.getId();
        boolean coveredByExplicitRule =
                activeRules.stream()
                        .anyMatch(
                                r ->
                                        r.getKind() == kind
                                                && ruleAppliesToDevice(r, device, zone.getId()));
        if (coveredByExplicitRule) {
            alertOperations.resolveFingerprint(
                    warehouseId, fingerprint, "Đã có quy tắc giám sát riêng thay thế ngưỡng khu vực");
            return;
        }
        if (violated) {
            boolean criticalColdZone =
                    temperature
                            && ("FROZEN".equalsIgnoreCase(zone.getZoneType())
                                    || "CHILLED".equalsIgnoreCase(zone.getZoneType())
                                    || actual.subtract(bound).abs().compareTo(new BigDecimal("2.0"))
                                            > 0);
            String severity = criticalColdZone ? "CRITICAL" : "HIGH";
            String unit = temperature ? " °C" : " %";
            String metricLabel =
                    switch (kind) {
                        case TEMPERATURE_HIGH -> "Nhiệt độ vượt ngưỡng khu " + zone.getCode();
                        case TEMPERATURE_LOW -> "Nhiệt độ thấp dưới ngưỡng khu " + zone.getCode();
                        case HUMIDITY_HIGH -> "Độ ẩm vượt ngưỡng khu " + zone.getCode();
                        case HUMIDITY_LOW -> "Độ ẩm thấp dưới ngưỡng khu " + zone.getCode();
                        default -> "Vượt ngưỡng khu " + zone.getCode();
                    };
            String message =
                    (device.isSimulated() ? "[GIẢ LẬP] " : "")
                            + metricLabel
                            + " · "
                            + device.getName()
                            + ": "
                            + plain(actual)
                            + unit
                            + " (ngưỡng khu "
                            + plain(bound)
                            + unit
                            + "). Cần kiểm tra chuỗi lạnh ngay.";
            alertOperations.raise(
                    warehouseId,
                    fingerprint,
                    kind.name(),
                    severity,
                    message,
                    device.getLocationId(),
                    null,
                    device.getId(),
                    null);
        } else {
            alertOperations.resolveFingerprint(
                    warehouseId,
                    fingerprint,
                    "Số đo đã quay về trong dải chuẩn của khu " + zone.getCode());
        }
    }

    private boolean continuous(
            WarehouseMonitoringRule rule,
            List<WarehouseSensorReading> samples,
            boolean violation,
            int minutes,
            int gap,
            Instant now) {
        Instant start = null, previous = null;
        for (var sample : samples) {
            var time = sample.getRecordedAt();
            if (violates(rule, sample) != violation) {
                start = null;
                previous = time;
                continue;
            }
            if (start == null
                    || (previous != null
                            && Duration.between(previous, time).compareTo(Duration.ofSeconds(gap))
                                    > 0)) start = time;
            previous = time;
        }
        return start != null && !start.isAfter(now.minusSeconds(minutes * 60L));
    }

    private boolean violates(WarehouseMonitoringRule rule, WarehouseSensorReading reading) {
        return switch (rule.getKind()) {
            case TEMPERATURE_HIGH -> reading.getTemperature().compareTo(rule.getThreshold()) > 0;
            case TEMPERATURE_LOW -> reading.getTemperature().compareTo(rule.getThreshold()) < 0;
            case HUMIDITY_HIGH -> reading.getHumidity().compareTo(rule.getThreshold()) > 0;
            case HUMIDITY_LOW -> reading.getHumidity().compareTo(rule.getThreshold()) < 0;
            default -> false;
        };
    }

    private void evaluateStock(
            UUID warehouseId, WarehouseMonitoringRule rule, Map<UUID, UUID> locationZoneId) {
        Map<String, BigDecimal> quantity = new HashMap<>();
        Map<String, LocalDate> expiry = new HashMap<>();
        Map<String, String> codes = new HashMap<>();
        for (var b :
                balances.findByWarehouseIdOrderByExpiryDateAscLotIdAscLocationIdAsc(warehouseId)) {
            if (rule.getLocationId() != null && !rule.getLocationId().equals(b.getLocationId()))
                continue;
            if (rule.getZoneId() != null
                    && !rule.getZoneId().equals(locationZoneId.get(b.getLocationId()))) continue;
            quantity.merge(b.getLotId(), b.getQuantityKg(), BigDecimal::add);
            expiry.merge(b.getLotId(), b.getExpiryDate(), (a, c) -> a.isBefore(c) ? a : c);
            codes.put(b.getLotId(), b.getLotCode());
        }
        Set<String> live = new HashSet<>();
        var today = LocalDate.ofInstant(clock.instant(), ZoneId.of("Asia/Ho_Chi_Minh"));
        boolean percent = rule.getKind() == RuleKind.SHELF_LIFE_LOW_HIGH_STOCK;
        var harvested =
                percent ? lots.harvestDates(quantity.keySet()) : Map.<String, LocalDate>of();
        for (var entry : quantity.entrySet()) {
            long days = ChronoUnit.DAYS.between(today, expiry.get(entry.getKey()));
            String fingerprint = "RULE:" + rule.getId() + ":LOT:" + entry.getKey();
            if (entry.getValue().compareTo(rule.getMinQuantityKg()) <= 0) continue;
            String remaining = days + " ngày";
            boolean near = days <= rule.getThreshold().intValue();
            String severity = rule.getSeverity();
            if (percent) {
                var harvest = harvested.get(entry.getKey());
                long life =
                        harvest == null
                                ? 0
                                : ChronoUnit.DAYS.between(harvest, expiry.get(entry.getKey()));
                if (life <= 0 || harvest.isAfter(today)) {
                    // Unknown metadata cannot prove recovery of an existing stock incident.
                    live.add(fingerprint);
                    String missing = "RULE:" + rule.getId() + ":SOURCE:" + entry.getKey();
                    live.add(missing);
                    alertOperations.raise(
                            warehouseId,
                            missing,
                            "SHELF_LIFE_DATA_MISSING",
                            "HIGH",
                            rule.getName()
                                    + " · "
                                    + codes.get(entry.getKey())
                                    + ": thiếu ngày thu hoạch hợp lệ; chưa thể đánh giá % hạn dùng",
                            rule.getLocationId(),
                            rule.getId(),
                            null,
                            entry.getKey());
                    continue;
                }
                if (days < 0) {
                    near = true;
                    remaining = "0% (ĐÃ HẾT HẠN) (" + days + " ngày)";
                    severity = "CRITICAL";
                } else if (days == 0) {
                    near = true;
                    remaining = "0% (HẾT HẠN HÔM NAY)";
                    severity = "HIGH";
                } else {
                    var remainingTimes100 = BigDecimal.valueOf(days).multiply(new BigDecimal("100"));
                    near =
                            remainingTimes100.compareTo(
                                            rule.getThreshold().multiply(BigDecimal.valueOf(life)))
                                    < 0;
                    remaining =
                            plain(
                                            remainingTimes100.divide(
                                                    BigDecimal.valueOf(life),
                                                    1,
                                                    java.math.RoundingMode.HALF_UP))
                                    + "% hạn dùng ("
                                    + days
                                    + " ngày)";
                }
            } else if (days < 0) {
                severity = "CRITICAL";
            }
            if (near) {
                live.add(fingerprint);
                alertOperations.raise(
                        warehouseId,
                        fingerprint,
                        rule.getKind().name(),
                        severity,
                        rule.getName()
                                + " · "
                                + codes.get(entry.getKey())
                                + ": còn "
                                + remaining
                                + ", tồn thực tế "
                                + plain(entry.getValue())
                                + " kg",
                        rule.getLocationId(),
                        rule.getId(),
                        null,
                        entry.getKey());
            }
        }
        for (var alert : alerts.findByWarehouseIdOrderByUpdatedAtDesc(warehouseId))
            if (rule.getId().equals(alert.getRuleId()) && !live.contains(alert.getFingerprint()))
                alertOperations.resolve(alert, "Tồn và hạn dùng không còn thỏa quy tắc", "SYSTEM");
    }

    private String plain(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString().replace('.', ',');
    }
}
