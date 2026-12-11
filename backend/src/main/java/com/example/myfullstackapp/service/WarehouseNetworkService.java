package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseNetworkDto.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Service
@RequiredArgsConstructor
public class WarehouseNetworkService {
    private final WarehouseRepository warehouses;
    private final WarehouseZoneRepository zones;
    private final StorageLocationRepository locations;
    private final InventoryService inventory;
    private final RiskAlertRepository alerts;
    private final WarehouseDocumentRepository documents;
    private final WarehouseRiskService risks;
    private final WarehouseMonitoringService monitoring;
    private final UserRepository users;

    @Autowired(required = false)
    private StockBalanceRepository stockBalances;

    @Autowired(required = false)
    private RiskRuleRepository riskRules;

    @Autowired(required = false)
    private WarehouseSensorDeviceRepository sensorDevices;

    @Autowired(required = false)
    private WarehouseSensorReadingRepository sensorReadings;

    @Autowired(required = false)
    private WarehouseMonitoringSettingsRepository monitoringSettings;

    @Transactional(readOnly = true)
    public NetworkOverviewResponse overview(String regionFilter) {
        return overview(regionFilter, null);
    }

    @Transactional(readOnly = true)
    public NetworkOverviewResponse overview(
            String regionFilter, Set<UUID> allowedWarehouseIds) {
        var allWarehouses = warehouses.findAll(Sort.by("region", "name", "id"));
        LocalDate today = InventoryService.today();
        Instant now = Instant.now();
        String normalizedFilter =
                regionFilter == null || regionFilter.isBlank() ? null : regionFilter.trim();

        List<Warehouse> filteredWarehouses = new ArrayList<>();
        for (var w : allWarehouses) {
            if (allowedWarehouseIds != null && !allowedWarehouseIds.contains(w.getId())) {
                continue;
            }
            String region =
                    w.getRegion() == null || w.getRegion().isBlank()
                            ? "CHUA_PHAN_VUNG"
                            : w.getRegion().trim();
            if (normalizedFilter != null && !region.equalsIgnoreCase(normalizedFilter)) {
                continue;
            }
            filteredWarehouses.add(w);
        }

        List<UUID> warehouseIds = filteredWarehouses.stream().map(Warehouse::getId).toList();
        Map<UUID, List<WarehouseZone>> zonesByWarehouse = batchZones(warehouseIds);
        Map<UUID, List<StorageLocation>> locationsByWarehouse = batchLocations(warehouseIds);
        Map<UUID, List<BalanceView>> stockByWarehouse = batchNonZeroStock(warehouseIds);
        Map<UUID, Integer> expiryDaysByWarehouse = batchExpiryWarningDays(warehouseIds);
        Map<UUID, List<RiskAlert>> alertsByWarehouse = batchActiveAlerts(warehouseIds);
        Map<UUID, Long> draftCountsByWarehouse = batchDraftCounts(warehouseIds);
        Map<UUID, Long> inTransitCountsByWarehouse = batchInTransitCounts(warehouseIds);
        Map<UUID, SensorSnapshot> sensorsByWarehouse = batchSensors(warehouseIds, now);

        List<WarehouseSummary> summaries = new ArrayList<>();
        Map<String, List<WarehouseSummary>> byRegion = new LinkedHashMap<>();

        int totalZones = 0;
        int totalLocations = 0;
        BigDecimal totalCapKg = BigDecimal.ZERO;
        BigDecimal totalOnHand = BigDecimal.ZERO;
        BigDecimal totalReserved = BigDecimal.ZERO;
        BigDecimal totalAvailable = BigDecimal.ZERO;
        long totalExpiring = 0;
        long totalHeld = 0;
        long totalOpenAlerts = 0;
        long totalCriticalAlerts = 0;
        long totalInTransit = 0;

        for (var w : filteredWarehouses) {
            String region =
                    w.getRegion() == null || w.getRegion().isBlank()
                            ? "CHUA_PHAN_VUNG"
                            : w.getRegion().trim();

            UUID wId = w.getId();
            var wZones = zonesByWarehouse.getOrDefault(wId, List.of());
            var wLocations = locationsByWarehouse.getOrDefault(wId, List.of());
            var stock = stockByWarehouse.getOrDefault(wId, List.of());
            int expiryWarningDays = expiryDaysByWarehouse.getOrDefault(wId, 3);

            BigDecimal onHand =
                    stock.stream()
                            .map(BalanceView::quantityKg)
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal reserved =
                    stock.stream()
                            .map(BalanceView::reservedKg)
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal available =
                    stock.stream()
                            .map(BalanceView::availableKg)
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal capTons =
                    w.getCapacityTons() == null ? BigDecimal.ZERO : w.getCapacityTons();
            BigDecimal capKg = capTons.multiply(new BigDecimal("1000"));
            BigDecimal allocatedTons =
                    wLocations.stream()
                            .map(StorageLocation::getCapacityTons)
                            .filter(Objects::nonNull)
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal occupancy =
                    capKg.signum() > 0
                            ? onHand.multiply(new BigDecimal("100"))
                                    .divide(capKg, 1, RoundingMode.HALF_UP)
                            : BigDecimal.ZERO;

            long expiringLots =
                    stock.stream()
                            .filter(
                                    b ->
                                            b.quantityKg().signum() > 0
                                                    && b.expiryDate() != null
                                                    && !b.expiryDate()
                                                            .isAfter(
                                                                    today.plusDays(
                                                                            expiryWarningDays)))
                            .count();
            long heldLots =
                    stock.stream().filter(b -> b.held() && b.quantityKg().signum() > 0).count();

            var activeAlerts = alertsByWarehouse.getOrDefault(wId, List.of());
            long openAlertCount = activeAlerts.size();
            long criticalAlertCount =
                    activeAlerts.stream()
                            .filter(a -> "CRITICAL".equalsIgnoreCase(a.getSeverity()))
                            .count();
            long draftCount = draftCountsByWarehouse.getOrDefault(wId, 0L);
            long incomingInTransit = inTransitCountsByWarehouse.getOrDefault(wId, 0L);

            SensorSnapshot sensorSnap =
                    sensorsByWarehouse.getOrDefault(wId, new SensorSnapshot(0, 0, null));
            ReadingView primaryReading = sensorSnap.primaryReading();
            int sensorOnline = sensorSnap.onlineCount();
            int activeDeviceCount = sensorSnap.activeCount();

            int activeLocs = (int) wLocations.stream().filter(StorageLocation::isActive).count();

            WarehouseSummary summary =
                    new WarehouseSummary(
                            wId,
                            w.getCode(),
                            w.getName(),
                            region,
                            w.getProvince(),
                            w.getWarehouseType() == null ? "COLD_HUB" : w.getWarehouseType(),
                            w.getLocation(),
                            w.getContactPhone(),
                            w.getManager() == null ? null : w.getManager().getId(),
                            w.getManager() == null ? null : w.getManager().getFullName(),
                            w.isActive(),
                            w.getCapacityTons(),
                            capKg,
                            allocatedTons,
                            w.getTempTargetC(),
                            w.getHumidityTarget(),
                            onHand,
                            reserved,
                            available,
                            occupancy,
                            wZones.size(),
                            wLocations.size(),
                            activeLocs,
                            expiringLots,
                            heldLots,
                            openAlertCount,
                            criticalAlertCount,
                            draftCount,
                            incomingInTransit,
                            primaryReading == null ? null : primaryReading.temperature(),
                            primaryReading == null ? null : primaryReading.humidity(),
                            sensorOnline,
                            activeDeviceCount);

            summaries.add(summary);
            byRegion.computeIfAbsent(region, k -> new ArrayList<>()).add(summary);

            totalZones += wZones.size();
            totalLocations += wLocations.size();
            totalCapKg = totalCapKg.add(capKg);
            totalOnHand = totalOnHand.add(onHand);
            totalReserved = totalReserved.add(reserved);
            totalAvailable = totalAvailable.add(available);
            totalExpiring += expiringLots;
            totalHeld += heldLots;
            totalOpenAlerts += openAlertCount;
            totalCriticalAlerts += criticalAlertCount;
            totalInTransit += incomingInTransit;
        }

        List<RegionSummary> regionSummaries =
                byRegion.entrySet().stream()
                        .map(
                                entry -> {
                                    var list = entry.getValue();
                                    BigDecimal rCap =
                                            list.stream()
                                                    .map(WarehouseSummary::capacityKg)
                                                    .reduce(BigDecimal.ZERO, BigDecimal::add);
                                    BigDecimal rOnHand =
                                            list.stream()
                                                    .map(WarehouseSummary::onHandKg)
                                                    .reduce(BigDecimal.ZERO, BigDecimal::add);
                                    BigDecimal rReserved =
                                            list.stream()
                                                    .map(WarehouseSummary::reservedKg)
                                                    .reduce(BigDecimal.ZERO, BigDecimal::add);
                                    BigDecimal rAvailable =
                                            list.stream()
                                                    .map(WarehouseSummary::availableKg)
                                                    .reduce(BigDecimal.ZERO, BigDecimal::add);
                                    BigDecimal rOcc =
                                            rCap.signum() > 0
                                                    ? rOnHand.multiply(new BigDecimal("100"))
                                                            .divide(rCap, 1, RoundingMode.HALF_UP)
                                                    : BigDecimal.ZERO;
                                    return new RegionSummary(
                                            entry.getKey(),
                                            list.size(),
                                            (int) list.stream().filter(WarehouseSummary::active).count(),
                                            rCap,
                                            rOnHand,
                                            rReserved,
                                            rAvailable,
                                            rOcc,
                                            list.stream()
                                                    .mapToLong(WarehouseSummary::openAlertCount)
                                                    .sum(),
                                            list.stream()
                                                    .mapToLong(WarehouseSummary::expiringLotCount)
                                                    .sum());
                                })
                        .toList();

        BigDecimal networkOccupancy =
                totalCapKg.signum() > 0
                        ? totalOnHand
                                .multiply(new BigDecimal("100"))
                                .divide(totalCapKg, 1, RoundingMode.HALF_UP)
                        : BigDecimal.ZERO;

        return new NetworkOverviewResponse(
                Instant.now(),
                summaries.size(),
                (int) summaries.stream().filter(WarehouseSummary::active).count(),
                totalZones,
                totalLocations,
                totalCapKg,
                totalOnHand,
                totalReserved,
                totalAvailable,
                networkOccupancy,
                totalExpiring,
                totalHeld,
                totalOpenAlerts,
                totalCriticalAlerts,
                totalInTransit,
                regionSummaries,
                summaries);
    }

    @Transactional(readOnly = true)
    public List<NetworkStockItem> searchNetworkInventory(
            String query, String regionFilter, UUID warehouseId, String zoneTypeFilter) {
        return searchNetworkInventory(query, regionFilter, warehouseId, zoneTypeFilter, null);
    }

    @Transactional(readOnly = true)
    public List<NetworkStockItem> searchNetworkInventory(
            String query,
            String regionFilter,
            UUID warehouseId,
            String zoneTypeFilter,
            Set<UUID> allowedWarehouseIds) {
        String q = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        String regionNorm =
                regionFilter == null || regionFilter.isBlank() ? null : regionFilter.trim();
        String zoneTypeNorm =
                zoneTypeFilter == null || zoneTypeFilter.isBlank()
                        ? null
                        : zoneTypeFilter.trim().toUpperCase(Locale.ROOT);

        var allWarehouses =
                warehouseId != null
                        ? warehouses.findById(warehouseId).map(List::of).orElse(List.of())
                        : warehouses.findAll(Sort.by("region", "name", "id"));

        List<Warehouse> matchedWarehouses = new ArrayList<>();
        for (var w : allWarehouses) {
            if (allowedWarehouseIds != null && !allowedWarehouseIds.contains(w.getId())) {
                continue;
            }
            String region =
                    w.getRegion() == null || w.getRegion().isBlank()
                            ? "CHUA_PHAN_VUNG"
                            : w.getRegion().trim();
            if (regionNorm != null && !region.equalsIgnoreCase(regionNorm)) continue;
            matchedWarehouses.add(w);
        }
        List<UUID> matchedIds = matchedWarehouses.stream().map(Warehouse::getId).toList();
        Map<UUID, List<StorageLocation>> locsByWarehouse = batchLocations(matchedIds);
        Map<UUID, List<BalanceView>> stockByWarehouse = batchNonZeroStock(matchedIds);

        List<NetworkStockItem> results = new ArrayList<>();
        for (var w : matchedWarehouses) {
            String region =
                    w.getRegion() == null || w.getRegion().isBlank()
                            ? "CHUA_PHAN_VUNG"
                            : w.getRegion().trim();

            Map<UUID, StorageLocation> locById = new HashMap<>();
            for (var loc : locsByWarehouse.getOrDefault(w.getId(), List.of())) {
                locById.put(loc.getId(), loc);
            }

            for (var b : stockByWarehouse.getOrDefault(w.getId(), List.of())) {
                StorageLocation loc = locById.get(b.locationId());
                WarehouseZone zone = loc == null ? null : loc.getZone();
                if (zoneTypeNorm != null
                        && (zone == null || !zoneTypeNorm.equalsIgnoreCase(zone.getZoneType()))) {
                    continue;
                }
                String resolvedName =
                        b.productName() != null && !b.productName().isBlank()
                                ? b.productName()
                                : b.productId();
                if (!q.isEmpty()) {
                    String haystack =
                            String.join(
                                            " ",
                                            safe(w.getCode()),
                                            safe(w.getName()),
                                            safe(region),
                                            safe(zone == null ? null : zone.getCode()),
                                            safe(zone == null ? null : zone.getName()),
                                            safe(loc == null ? null : loc.getCode()),
                                            safe(loc == null ? null : loc.getName()),
                                            safe(b.lotCode()),
                                            safe(b.lotId()),
                                            safe(b.productId()),
                                            safe(resolvedName))
                                    .toLowerCase(Locale.ROOT);
                    if (!haystack.contains(q)) continue;
                }
                results.add(
                        new NetworkStockItem(
                                b.id(),
                                w.getId(),
                                w.getCode(),
                                w.getName(),
                                region,
                                zone == null ? null : zone.getId(),
                                zone == null ? null : zone.getCode(),
                                zone == null ? null : zone.getName(),
                                zone == null ? null : zone.getZoneType(),
                                b.locationId(),
                                loc == null ? "" : loc.getCode(),
                                loc == null ? "" : loc.getName(),
                                b.lotId(),
                                b.lotCode(),
                                b.productId(),
                                resolvedName,
                                b.expiryDate(),
                                b.quantityKg(),
                                b.reservedKg(),
                                b.availableKg(),
                                b.held(),
                                b.receivedAt()));
            }
        }
        results.sort(
                Comparator.comparing(NetworkStockItem::expiryDate)
                        .thenComparing(NetworkStockItem::warehouseName)
                        .thenComparing(NetworkStockItem::locationCode));
        return results;
    }

    @Transactional(readOnly = true)
    public List<ManagerOption> listEligibleManagers() {
        return users.findAll(Sort.by("fullName", "email")).stream()
                .filter(User::isActive)
                .filter(
                        u ->
                                u.getRoles().stream()
                                        .anyMatch(
                                                r ->
                                                        r.getName() == RoleName.WAREHOUSE
                                                                || r.getName() == RoleName.ADMIN))
                .map(
                        u ->
                                new ManagerOption(
                                        u.getId(),
                                        u.getFullName(),
                                        u.getEmail(),
                                        u.getRoles().stream()
                                                .map(r -> r.getName().name())
                                                .sorted()
                                                .toList()))
                .toList();
    }

    private record SensorSnapshot(int activeCount, int onlineCount, ReadingView primaryReading) {}

    private Map<UUID, List<WarehouseZone>> batchZones(List<UUID> warehouseIds) {
        Map<UUID, List<WarehouseZone>> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        var batched = zones.findByWarehouseIdInOrderByCodeAsc(warehouseIds);
        if (batched != null) {
            for (var z : batched) {
                map.computeIfAbsent(z.getWarehouse().getId(), k -> new ArrayList<>()).add(z);
            }
        }
        return map;
    }

    private Map<UUID, List<StorageLocation>> batchLocations(List<UUID> warehouseIds) {
        Map<UUID, List<StorageLocation>> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        var batched = locations.findByWarehouseIdInOrderByCodeAsc(warehouseIds);
        if (batched != null) {
            for (var loc : batched) {
                map.computeIfAbsent(loc.getWarehouse().getId(), k -> new ArrayList<>()).add(loc);
            }
        }
        return map;
    }

    private Map<UUID, List<BalanceView>> batchNonZeroStock(List<UUID> warehouseIds) {
        Map<UUID, List<BalanceView>> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        if (stockBalances != null) {
            var rows =
                    stockBalances
                            .findByWarehouseIdInAndQuantityKgGreaterThanOrderByExpiryDateAscLotIdAscLocationIdAsc(
                                    warehouseIds, BigDecimal.ZERO);
            if (rows != null && !rows.isEmpty()) {
                for (var view : inventory.lotViews(rows).values()) {
                    map.computeIfAbsent(view.warehouseId(), k -> new ArrayList<>()).add(view);
                }
            }
            return map;
        }
        for (UUID wId : warehouseIds) {
            var list = inventory.nonZeroViews(wId, null);
            if (list != null && !list.isEmpty()) map.put(wId, list);
        }
        return map;
    }

    private Map<UUID, Integer> batchExpiryWarningDays(List<UUID> warehouseIds) {
        Map<UUID, Integer> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        if (riskRules != null) {
            for (var r : riskRules.findAllById(warehouseIds)) {
                map.put(r.getWarehouseId(), r.getExpiryWarningDays());
            }
            return map;
        }
        for (UUID wId : warehouseIds) {
            var r = risks.rule(wId);
            if (r != null) map.put(wId, r.expiryWarningDays());
        }
        return map;
    }

    private Map<UUID, List<RiskAlert>> batchActiveAlerts(List<UUID> warehouseIds) {
        Map<UUID, List<RiskAlert>> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        var batched =
                alerts.findByWarehouseIdInAndStatusNotOrderByUpdatedAtDesc(warehouseIds, "RESOLVED");
        if (batched != null) {
            for (var a : batched) {
                map.computeIfAbsent(a.getWarehouseId(), k -> new ArrayList<>()).add(a);
            }
        }
        return map;
    }

    private Map<UUID, Long> batchDraftCounts(List<UUID> warehouseIds) {
        Map<UUID, Long> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        var grouped =
                documents.countByWarehouseIdInAndStatusGrouped(
                        warehouseIds, WarehouseDocument.Status.DRAFT);
        if (grouped != null) {
            for (Object[] row : grouped) {
                if (row[0] instanceof UUID id && row[1] instanceof Number count) {
                    map.put(id, count.longValue());
                }
            }
        }
        return map;
    }

    private Map<UUID, Long> batchInTransitCounts(List<UUID> warehouseIds) {
        Map<UUID, Long> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        var grouped =
                documents.countByTargetWarehouseIdInAndTypeAndStatusGrouped(
                        warehouseIds,
                        WarehouseDocument.Type.TRANSFER,
                        WarehouseDocument.Status.IN_TRANSIT);
        if (grouped != null) {
            for (Object[] row : grouped) {
                if (row[0] instanceof UUID id && row[1] instanceof Number count) {
                    map.put(id, count.longValue());
                }
            }
        }
        return map;
    }

    private Map<UUID, SensorSnapshot> batchSensors(List<UUID> warehouseIds, Instant now) {
        Map<UUID, SensorSnapshot> map = new HashMap<>();
        if (warehouseIds.isEmpty()) return map;
        if (sensorDevices != null && sensorReadings != null) {
            var activeDevices =
                    sensorDevices.findByWarehouseIdInAndActiveTrueOrderByCreatedAtAsc(warehouseIds);
            Map<UUID, List<WarehouseSensorDevice>> devicesByWh = new HashMap<>();
            for (var d : activeDevices) {
                devicesByWh.computeIfAbsent(d.getWarehouseId(), k -> new ArrayList<>()).add(d);
            }
            Map<UUID, Integer> gapByWh = new HashMap<>();
            if (monitoringSettings != null) {
                for (var s : monitoringSettings.findAllById(warehouseIds)) {
                    gapByWh.put(s.getWarehouseId(), s.getMaxGapSeconds());
                }
            }
            Map<UUID, WarehouseSensorReading> latestByDevice = new HashMap<>();
            if (!activeDevices.isEmpty()) {
                var deviceIds = activeDevices.stream().map(WarehouseSensorDevice::getId).toList();
                sensorReadings.findLatestForDevices(deviceIds).stream()
                        .sorted(
                                Comparator.comparing(WarehouseSensorReading::getRecordedAt)
                                        .thenComparing(WarehouseSensorReading::getReceivedAt)
                                        .reversed())
                        .forEach(r -> latestByDevice.putIfAbsent(r.getDeviceId(), r));
            }
            for (UUID wId : warehouseIds) {
                var devs = devicesByWh.getOrDefault(wId, List.of());
                int gap = gapByWh.getOrDefault(wId, 120);
                List<ReadingView> views = new ArrayList<>();
                for (var d : devs) {
                    var r = latestByDevice.get(d.getId());
                    if (r != null) {
                        views.add(WarehouseMonitoringService.readingView(r, d, gap, now));
                    }
                }
                int online = (int) views.stream().filter(ReadingView::fresh).count();
                ReadingView primary =
                        views.stream()
                                .filter(ReadingView::fresh)
                                .findFirst()
                                .orElse(views.isEmpty() ? null : views.getFirst());
                map.put(wId, new SensorSnapshot(devs.size(), online, primary));
            }
            return map;
        }
        for (UUID wId : warehouseIds) {
            var activeDevices =
                    monitoring.devices(wId).stream().filter(DeviceView::active).toList();
            var latestReadings = monitoring.latest(wId);
            int sensorOnline = (int) latestReadings.stream().filter(ReadingView::fresh).count();
            ReadingView primaryReading =
                    latestReadings.stream()
                            .filter(ReadingView::fresh)
                            .findFirst()
                            .orElse(latestReadings.isEmpty() ? null : latestReadings.getFirst());
            map.put(wId, new SensorSnapshot(activeDevices.size(), sensorOnline, primaryReading));
        }
        return map;
    }

    private String safe(String s) {
        return s == null ? "" : s;
    }
}
