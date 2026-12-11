package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseNetworkDto.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;

import lombok.RequiredArgsConstructor;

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

    @Transactional(readOnly = true)
    public NetworkOverviewResponse overview(String regionFilter) {
        var allWarehouses = warehouses.findAll(Sort.by("region", "name", "id"));
        LocalDate today = InventoryService.today();
        String normalizedFilter =
                regionFilter == null || regionFilter.isBlank() ? null : regionFilter.trim();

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

        for (var w : allWarehouses) {
            String region =
                    w.getRegion() == null || w.getRegion().isBlank() ? "CHUA_PHAN_VUNG" : w.getRegion().trim();
            if (normalizedFilter != null && !region.equalsIgnoreCase(normalizedFilter)) {
                continue;
            }

            UUID wId = w.getId();
            var wZones = zones.findByWarehouseIdOrderByCodeAsc(wId);
            var wLocations = locations.findByWarehouseIdOrderByCodeAsc(wId);
            var stock = inventory.nonZeroViews(wId, null);
            int expiryWarningDays = risks.rule(wId).expiryWarningDays();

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

            var activeAlerts =
                    alerts.findByWarehouseIdAndStatusNotOrderByUpdatedAtDesc(wId, "RESOLVED")
                            .stream()
                            .filter(
                                    a ->
                                            a.getMessage() == null
                                                    || !a.getMessage().startsWith("[GIẢ LẬP] "))
                            .toList();
            long openAlertCount = activeAlerts.size();
            long criticalAlertCount =
                    activeAlerts.stream()
                            .filter(a -> "CRITICAL".equalsIgnoreCase(a.getSeverity()))
                            .count();
            long draftCount =
                    documents.countByWarehouseIdAndStatus(wId, WarehouseDocument.Status.DRAFT);
            long incomingInTransit =
                    documents.countByTargetWarehouseIdAndTypeAndStatus(
                            wId,
                            WarehouseDocument.Type.TRANSFER,
                            WarehouseDocument.Status.IN_TRANSIT);

            var activeDevices =
                    monitoring.devices(wId).stream().filter(DeviceView::active).toList();
            var latestReadings = monitoring.latest(wId);
            int sensorOnline =
                    (int) latestReadings.stream().filter(ReadingView::fresh).count();
            ReadingView primaryReading =
                    latestReadings.stream()
                            .filter(ReadingView::fresh)
                            .findFirst()
                            .orElse(latestReadings.isEmpty() ? null : latestReadings.get(0));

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
                            activeDevices.size());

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

        List<NetworkStockItem> results = new ArrayList<>();
        for (var w : allWarehouses) {
            String region =
                    w.getRegion() == null || w.getRegion().isBlank() ? "CHUA_PHAN_VUNG" : w.getRegion().trim();
            if (regionNorm != null && !region.equalsIgnoreCase(regionNorm)) continue;

            Map<UUID, StorageLocation> locById = new HashMap<>();
            for (var loc : locations.findByWarehouseIdOrderByCodeAsc(w.getId())) {
                locById.put(loc.getId(), loc);
            }

            for (var b : inventory.nonZeroViews(w.getId(), null)) {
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

    private String safe(String s) {
        return s == null ? "" : s;
    }
}
