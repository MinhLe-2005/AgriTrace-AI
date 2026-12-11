package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.dto.warehouse.WarehouseZoneDto.*;
import com.example.myfullstackapp.entity.StorageLocation;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseZone;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.StorageLocationRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.example.myfullstackapp.repository.WarehouseZoneRepository;

import lombok.RequiredArgsConstructor;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

@Service
@RequiredArgsConstructor
public class WarehouseZoneService {
    private static final Set<String> VALID_TYPES =
            Set.of("FROZEN", "CHILLED", "AMBIENT", "QUARANTINE", "RECEIVING", "DISPATCH");

    private final WarehouseRepository warehouses;
    private final WarehouseZoneRepository zones;
    private final StorageLocationRepository locations;
    private final InventoryService inventory;

    @Transactional(readOnly = true)
    public List<ZoneResponse> list(UUID warehouseId) {
        if (!warehouses.existsById(warehouseId)) {
            throw new ResourceNotFoundException("Warehouse not found");
        }
        var zoneEntities = zones.findByWarehouseIdOrderByCodeAsc(warehouseId);
        var locs = locations.findByWarehouseIdOrderByCodeAsc(warehouseId);
        var stock = inventory.nonZeroViews(warehouseId, null);

        Map<UUID, List<StorageLocation>> locsByZone = new HashMap<>();
        Map<UUID, UUID> zoneByLocation = new HashMap<>();
        for (var loc : locs) {
            if (loc.getZone() != null) {
                UUID zId = loc.getZone().getId();
                locsByZone.computeIfAbsent(zId, k -> new ArrayList<>()).add(loc);
                zoneByLocation.put(loc.getId(), zId);
            }
        }

        Map<UUID, List<BalanceView>> stockByZone = new HashMap<>();
        for (var b : stock) {
            UUID zId = zoneByLocation.get(b.locationId());
            if (zId != null) {
                stockByZone.computeIfAbsent(zId, k -> new ArrayList<>()).add(b);
            }
        }

        return zoneEntities.stream()
                .map(
                        z ->
                                toResponse(
                                        z,
                                        locsByZone.getOrDefault(z.getId(), List.of()),
                                        stockByZone.getOrDefault(z.getId(), List.of())))
                .toList();
    }

    @Transactional
    public ZoneResponse create(UUID warehouseId, ZoneCreateRequest req) {
        Warehouse warehouse =
                warehouses
                        .findByIdForUpdate(warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
        if (!warehouse.isActive()) {
            throw new ConflictException("Warehouse is inactive");
        }
        String code = normalizeCode(req.code());
        if (zones.existsByWarehouseIdAndCode(warehouseId, code)) {
            throw new ConflictException("Mã khu vực '" + code + "' đã tồn tại trong kho này");
        }
        String type = normalizeType(req.zoneType());
        validateRanges(req.tempMinC(), req.tempMaxC(), req.humidityMin(), req.humidityMax());
        if (req.capacityTons() != null) {
            validateWarehouseZoneCapacity(warehouse, req.capacityTons(), null);
        }

        WarehouseZone zone =
                WarehouseZone.builder()
                        .warehouse(warehouse)
                        .code(code)
                        .name(req.name().trim())
                        .zoneType(type)
                        .capacityTons(req.capacityTons())
                        .tempMinC(req.tempMinC())
                        .tempMaxC(req.tempMaxC())
                        .humidityMin(req.humidityMin())
                        .humidityMax(req.humidityMax())
                        .colorHex(normalizeColor(req.colorHex(), type))
                        .description(
                                req.description() == null || req.description().isBlank()
                                        ? null
                                        : req.description().trim())
                        .active(true)
                        .build();
        WarehouseZone saved = zones.saveAndFlush(zone);
        return toResponse(saved, List.of(), List.of());
    }

    @Transactional
    public ZoneResponse update(UUID warehouseId, UUID zoneId, ZoneUpdateRequest req) {
        Warehouse warehouse =
                warehouses
                        .findByIdForUpdate(warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
        if (!warehouse.isActive()) {
            throw new ConflictException("Warehouse is inactive");
        }
        WarehouseZone zone =
                zones.findByIdAndWarehouseId(zoneId, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Zone not found"));
        String code = normalizeCode(req.code());
        if (zones.existsByWarehouseIdAndCodeAndIdNot(warehouseId, code, zoneId)) {
            throw new ConflictException("Mã khu vực '" + code + "' đã tồn tại trong kho này");
        }
        String type = normalizeType(req.zoneType());
        validateRanges(req.tempMinC(), req.tempMaxC(), req.humidityMin(), req.humidityMax());
        if (req.capacityTons() != null) {
            if (zone.isActive()) {
                validateWarehouseZoneCapacity(warehouse, req.capacityTons(), zoneId);
            } else if (req.capacityTons().compareTo(warehouse.getCapacityTons()) > 0) {
                throw new ConflictException("Sức chứa khu vực không được vượt tổng sức chứa kho");
            }
            BigDecimal allocatedRacks =
                    locations.sumCapacityTonsByWarehouseIdAndZoneId(warehouseId, zoneId);
            if (allocatedRacks != null && req.capacityTons().compareTo(allocatedRacks) < 0) {
                throw new ConflictException(
                        "Không thể giảm sức chứa khu vực thấp hơn tổng sức chứa các kệ hiện có ("
                                + allocatedRacks.stripTrailingZeros().toPlainString()
                                + " tấn)");
            }
        }
        zone.setCode(code);
        zone.setName(req.name().trim());
        zone.setZoneType(type);
        zone.setCapacityTons(req.capacityTons());
        zone.setTempMinC(req.tempMinC());
        zone.setTempMaxC(req.tempMaxC());
        zone.setHumidityMin(req.humidityMin());
        zone.setHumidityMax(req.humidityMax());
        zone.setColorHex(normalizeColor(req.colorHex(), type));
        zone.setDescription(
                req.description() == null || req.description().isBlank()
                        ? null
                        : req.description().trim());
        WarehouseZone saved = zones.saveAndFlush(zone);
        return list(warehouseId).stream()
                .filter(z -> z.id().equals(saved.getId()))
                .findFirst()
                .orElseGet(() -> toResponse(saved, List.of(), List.of()));
    }

    @Transactional
    public ZoneResponse setActive(UUID warehouseId, UUID zoneId, boolean active) {
        Warehouse warehouse =
                warehouses
                        .findByIdForUpdate(warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
        WarehouseZone zone =
                zones.findByIdAndWarehouseId(zoneId, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Zone not found"));
        if (active && !warehouse.isActive()) {
            throw new ConflictException("Warehouse is inactive");
        }
        if (active && !zone.isActive() && zone.getCapacityTons() != null) {
            validateWarehouseZoneCapacity(warehouse, zone.getCapacityTons(), zoneId);
        }
        if (!active) {
            var zoneLocations =
                    locations.findByWarehouseIdAndZoneIdOrderByCodeAsc(warehouseId, zoneId);
            boolean hasActiveLocs = zoneLocations.stream().anyMatch(StorageLocation::isActive);
            if (hasActiveLocs) {
                throw new ConflictException(
                        "Khu vực vẫn còn vị trí/kệ đang hoạt động. Hãy chuyển kệ sang khu khác hoặc ngừng kệ trước.");
            }
        }
        zone.setActive(active);
        zones.saveAndFlush(zone);
        return list(warehouseId).stream()
                .filter(z -> z.id().equals(zoneId))
                .findFirst()
                .orElseGet(() -> toResponse(zone, List.of(), List.of()));
    }

    private ZoneResponse toResponse(
            WarehouseZone z, List<StorageLocation> zoneLocs, List<BalanceView> balances) {
        int totalLocs = zoneLocs.size();
        int activeLocs = (int) zoneLocs.stream().filter(StorageLocation::isActive).count();
        BigDecimal allocatedTons =
                zoneLocs.stream()
                        .map(StorageLocation::getCapacityTons)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal onHandKg =
                balances.stream()
                        .map(BalanceView::quantityKg)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal reservedKg =
                balances.stream()
                        .map(BalanceView::reservedKg)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal availableKg =
                balances.stream()
                        .map(BalanceView::availableKg)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal capTons =
                z.getCapacityTons() != null && z.getCapacityTons().signum() > 0
                        ? z.getCapacityTons()
                        : allocatedTons;
        BigDecimal capKg = capTons.multiply(new BigDecimal("1000"));
        BigDecimal occupancy =
                capKg.signum() > 0
                        ? onHandKg.multiply(new BigDecimal("100"))
                                .divide(capKg, 1, RoundingMode.HALF_UP)
                        : BigDecimal.ZERO;

        return new ZoneResponse(
                z.getId(),
                z.getWarehouse().getId(),
                z.getCode(),
                z.getName(),
                z.getZoneType(),
                z.getCapacityTons(),
                z.getTempMinC(),
                z.getTempMaxC(),
                z.getHumidityMin(),
                z.getHumidityMax(),
                z.getColorHex(),
                z.getDescription(),
                z.isActive(),
                totalLocs,
                activeLocs,
                allocatedTons,
                onHandKg,
                reservedKg,
                availableKg,
                occupancy,
                z.getCreatedAt(),
                z.getUpdatedAt());
    }

    private void validateWarehouseZoneCapacity(
            Warehouse warehouse, BigDecimal requestedCapacity, UUID excludeZoneId) {
        if (requestedCapacity.compareTo(warehouse.getCapacityTons()) > 0) {
            throw new ConflictException("Sức chứa khu vực không được vượt tổng sức chứa kho");
        }
        BigDecimal otherZones =
                excludeZoneId == null
                        ? zones.sumActiveCapacityTonsByWarehouseId(warehouse.getId())
                        : zones.sumActiveCapacityTonsByWarehouseIdExcluding(
                                warehouse.getId(), excludeZoneId);
        BigDecimal totalZones =
                (otherZones == null ? BigDecimal.ZERO : otherZones).add(requestedCapacity);
        if (totalZones.compareTo(warehouse.getCapacityTons()) > 0) {
            throw new ConflictException(
                    "Tổng sức chứa các khu vực hoạt động ("
                            + totalZones.stripTrailingZeros().toPlainString()
                            + " tấn) vượt tổng sức chứa kho ("
                            + warehouse.getCapacityTons().stripTrailingZeros().toPlainString()
                            + " tấn)");
        }
    }

    private String normalizeCode(String code) {
        return code.trim().toUpperCase(Locale.ROOT);
    }

    private String normalizeType(String type) {
        String normalized = type.trim().toUpperCase(Locale.ROOT);
        if (!VALID_TYPES.contains(normalized)) {
            throw new IllegalArgumentException("Loại khu vực không hợp lệ: " + type);
        }
        return normalized;
    }

    private void validateRanges(
            BigDecimal tempMin, BigDecimal tempMax, BigDecimal humMin, BigDecimal humMax) {
        if (tempMin.compareTo(tempMax) > 0) {
            throw new IllegalArgumentException(
                    "Nhiệt độ tối thiểu không được lớn hơn nhiệt độ tối đa");
        }
        if (humMin.compareTo(humMax) > 0) {
            throw new IllegalArgumentException("Độ ẩm tối thiểu không được lớn hơn độ ẩm tối đa");
        }
    }

    private String normalizeColor(String colorHex, String zoneType) {
        if (colorHex != null && colorHex.trim().matches("#[0-9a-fA-F]{6}")) {
            return colorHex.trim();
        }
        return switch (zoneType) {
            case "FROZEN" -> "#1d4ed8";
            case "CHILLED" -> "#0f766e";
            case "AMBIENT" -> "#15803d";
            case "QUARANTINE" -> "#b91c1c";
            case "RECEIVING" -> "#b45309";
            case "DISPATCH" -> "#7c3aed";
            default -> "#0f766e";
        };
    }
}
