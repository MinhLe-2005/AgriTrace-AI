package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.*;
import com.example.myfullstackapp.entity.StorageLocation;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseZone;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.mapper.StorageLocationMapper;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StorageLocationRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.example.myfullstackapp.repository.WarehouseZoneRepository;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
public class StorageLocationService {
    private final WarehouseRepository warehouseRepository;
    private final StorageLocationRepository storageLocationRepository;
    private final StorageLocationMapper storageLocationMapper;
    private final CapacityValidationService capacityValidationService;
    private final StockBalanceRepository stockBalances;
    private final WarehouseZoneRepository warehouseZoneRepository;

    @Autowired
    public StorageLocationService(
            WarehouseRepository warehouseRepository,
            StorageLocationRepository storageLocationRepository,
            StorageLocationMapper storageLocationMapper,
            CapacityValidationService capacityValidationService,
            StockBalanceRepository stockBalances,
            WarehouseZoneRepository warehouseZoneRepository) {
        this.warehouseRepository = warehouseRepository;
        this.storageLocationRepository = storageLocationRepository;
        this.storageLocationMapper = storageLocationMapper;
        this.capacityValidationService = capacityValidationService;
        this.stockBalances = stockBalances;
        this.warehouseZoneRepository = warehouseZoneRepository;
    }

    public StorageLocationService(
            WarehouseRepository warehouseRepository,
            StorageLocationRepository storageLocationRepository,
            StorageLocationMapper storageLocationMapper,
            CapacityValidationService capacityValidationService,
            StockBalanceRepository stockBalances) {
        this(
                warehouseRepository,
                storageLocationRepository,
                storageLocationMapper,
                capacityValidationService,
                stockBalances,
                null);
    }

    @Transactional(readOnly = true)
    public List<StorageLocationResponse> getAll(UUID warehouseId) {
        if (!warehouseRepository.existsById(warehouseId))
            throw new ResourceNotFoundException("Warehouse not found");
        return storageLocationRepository.findByWarehouseIdOrderByCodeAsc(warehouseId).stream()
                .map(storageLocationMapper::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public StorageLocationResponse getById(UUID warehouseId, UUID id) {
        return storageLocationMapper.toResponse(findLocation(warehouseId, id));
    }

    @Transactional
    public StorageLocationResponse create(UUID warehouseId, StorageLocationCreateRequest request) {
        Warehouse warehouse = lockWarehouse(warehouseId);
        requireActive(warehouse);
        String code = normalizeCode(request.code());
        if (storageLocationRepository.existsByWarehouseIdAndCode(warehouseId, code))
            throw new ConflictException("Storage location code already exists in warehouse");
        WarehouseZone zone = resolveZone(warehouseId, request.zoneId(), true);
        validateZoneAllocation(warehouseId, zone, null, request.capacityTons());
        var allocated =
                storageLocationRepository
                        .sumCapacityTonsByWarehouseId(warehouseId)
                        .add(request.capacityTons());
        capacityValidationService.validateAllocation(warehouse.getCapacityTons(), allocated);
        StorageLocation location =
                StorageLocation.builder()
                        .warehouse(warehouse)
                        .zone(zone)
                        .code(code)
                        .name(request.name().trim())
                        .capacityTons(request.capacityTons())
                        .tempTargetC(request.tempTargetC())
                        .humidityTarget(request.humidityTarget())
                        .build();
        return storageLocationMapper.toResponse(storageLocationRepository.saveAndFlush(location));
    }

    @Transactional
    public StorageLocationResponse update(
            UUID warehouseId, UUID id, StorageLocationUpdateRequest request) {
        Warehouse warehouse = lockWarehouse(warehouseId);
        requireActive(warehouse);
        StorageLocation location = findLocation(warehouseId, id);
        String code = normalizeCode(request.code());
        if (stockBalances
                        .sumQuantityByLocation(id)
                        .compareTo(
                                request.capacityTons().multiply(new java.math.BigDecimal("1000")))
                > 0) {
            throw new ConflictException("Location capacity cannot be reduced below actual stock");
        }
        if (storageLocationRepository.existsByWarehouseIdAndCodeAndIdNot(warehouseId, code, id))
            throw new ConflictException("Storage location code already exists in warehouse");
        WarehouseZone zone = resolveZone(warehouseId, request.zoneId(), true);
        java.math.BigDecimal previousInTargetZone =
                location.getZone() != null
                                && zone != null
                                && location.getZone().getId().equals(zone.getId())
                        ? location.getCapacityTons()
                        : java.math.BigDecimal.ZERO;
        validateZoneAllocation(
                warehouseId, zone, previousInTargetZone, request.capacityTons());
        var allocated =
                storageLocationRepository
                        .sumCapacityTonsByWarehouseId(warehouseId)
                        .subtract(location.getCapacityTons())
                        .add(request.capacityTons());
        capacityValidationService.validateAllocation(warehouse.getCapacityTons(), allocated);
        location.setZone(zone);
        location.setCode(code);
        location.setName(request.name().trim());
        location.setCapacityTons(request.capacityTons());
        location.setTempTargetC(request.tempTargetC());
        location.setHumidityTarget(request.humidityTarget());
        return storageLocationMapper.toResponse(storageLocationRepository.saveAndFlush(location));
    }

    @Transactional
    public StorageLocationResponse setActive(UUID warehouseId, UUID id, boolean active) {
        Warehouse warehouse = lockWarehouse(warehouseId);
        StorageLocation location = findLocation(warehouseId, id);
        if (active) {
            requireActive(warehouse);
            if (location.getZone() != null && !location.getZone().isActive()) {
                throw new ConflictException(
                        "Khu vực '"
                                + location.getZone().getCode()
                                + "' đang ngừng hoạt động, hãy kích hoạt khu vực trước.");
            }
        } else if (stockBalances != null) {
            var stock = stockBalances.sumQuantityByLocation(id);
            if (stock != null && stock.signum() > 0) {
                throw new ConflictException(
                        "Không thể ngừng vị trí đang còn "
                                + stock.stripTrailingZeros().toPlainString()
                                + " kg tồn kho. Hãy chuyển kệ/xuất kho trước.");
            }
        }
        location.setActive(active);
        return storageLocationMapper.toResponse(storageLocationRepository.saveAndFlush(location));
    }

    private void validateZoneAllocation(
            UUID warehouseId,
            WarehouseZone zone,
            java.math.BigDecimal subtractExisting,
            java.math.BigDecimal requestedCapacity) {
        if (zone == null || zone.getCapacityTons() == null) return;
        java.math.BigDecimal current =
                storageLocationRepository.sumCapacityTonsByWarehouseIdAndZoneId(
                        warehouseId, zone.getId());
        java.math.BigDecimal base = current == null ? java.math.BigDecimal.ZERO : current;
        if (subtractExisting != null) {
            base = base.subtract(subtractExisting);
        }
        java.math.BigDecimal projected = base.add(requestedCapacity);
        if (projected.compareTo(zone.getCapacityTons()) > 0) {
            throw new ConflictException(
                    "Tổng sức chứa vị trí/kệ ("
                            + projected.stripTrailingZeros().toPlainString()
                            + " tấn) vượt sức chứa khu vực "
                            + zone.getCode()
                            + " ("
                            + zone.getCapacityTons().stripTrailingZeros().toPlainString()
                            + " tấn)");
        }
    }

    private WarehouseZone resolveZone(UUID warehouseId, UUID zoneId, boolean requireActive) {
        if (zoneId == null) return null;
        if (warehouseZoneRepository == null) return null;
        WarehouseZone zone =
                warehouseZoneRepository
                        .findByIdAndWarehouseId(zoneId, warehouseId)
                        .orElseThrow(
                                () ->
                                        new ResourceNotFoundException(
                                                "Khu vực không tồn tại trong kho này"));
        if (requireActive && !zone.isActive()) {
            throw new ConflictException("Khu vực đã ngừng hoạt động, không thể gán vị trí mới");
        }
        return zone;
    }

    private Warehouse lockWarehouse(UUID id) {
        // Every capacity mutation locks the parent first, including warehouse capacity updates.
        return warehouseRepository
                .findByIdForUpdate(id)
                .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
    }

    private StorageLocation findLocation(UUID warehouseId, UUID id) {
        return storageLocationRepository
                .findByIdAndWarehouseId(id, warehouseId)
                .orElseThrow(
                        () ->
                                new ResourceNotFoundException(
                                        "Storage location not found in warehouse"));
    }

    private void requireActive(Warehouse warehouse) {
        if (!warehouse.isActive()) throw new ConflictException("Warehouse is inactive");
    }

    private String normalizeCode(String code) {
        return code.trim().toUpperCase(Locale.ROOT);
    }
}
