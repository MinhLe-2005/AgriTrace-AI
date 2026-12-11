package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.*;
import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseDocument;
import com.example.myfullstackapp.entity.WarehouseUserAssignment;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.mapper.WarehouseMapper;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.StorageLocationRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.repository.WarehouseDocumentRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.example.myfullstackapp.repository.WarehouseUserAssignmentRepository;
import com.example.myfullstackapp.repository.WarehouseZoneRepository;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
public class WarehouseService {
    private final WarehouseRepository warehouseRepository;
    private final StorageLocationRepository storageLocationRepository;
    private final UserRepository userRepository;
    private final WarehouseMapper warehouseMapper;
    private final CapacityValidationService capacityValidationService;
    private final StockBalanceRepository stockBalanceRepository;
    private final StockReservationRepository stockReservationRepository;
    private final WarehouseDocumentRepository warehouseDocumentRepository;

    @Autowired(required = false)
    private WarehouseZoneRepository warehouseZoneRepository;

    @Autowired(required = false)
    private WarehouseUserAssignmentRepository assignmentRepository;

    @Autowired
    public WarehouseService(
            WarehouseRepository warehouseRepository,
            StorageLocationRepository storageLocationRepository,
            UserRepository userRepository,
            WarehouseMapper warehouseMapper,
            CapacityValidationService capacityValidationService,
            StockBalanceRepository stockBalanceRepository,
            StockReservationRepository stockReservationRepository,
            WarehouseDocumentRepository warehouseDocumentRepository) {
        this.warehouseRepository = warehouseRepository;
        this.storageLocationRepository = storageLocationRepository;
        this.userRepository = userRepository;
        this.warehouseMapper = warehouseMapper;
        this.capacityValidationService = capacityValidationService;
        this.stockBalanceRepository = stockBalanceRepository;
        this.stockReservationRepository = stockReservationRepository;
        this.warehouseDocumentRepository = warehouseDocumentRepository;
    }

    public WarehouseService(
            WarehouseRepository warehouseRepository,
            StorageLocationRepository storageLocationRepository,
            UserRepository userRepository,
            WarehouseMapper warehouseMapper,
            CapacityValidationService capacityValidationService) {
        this(
                warehouseRepository,
                storageLocationRepository,
                userRepository,
                warehouseMapper,
                capacityValidationService,
                null,
                null,
                null);
    }

    @Transactional(readOnly = true)
    public List<WarehouseResponse> getAll() {
        return warehouseRepository.findAll(Sort.by("name", "id")).stream()
                .map(warehouseMapper::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public WarehouseResponse getById(UUID id) {
        return warehouseMapper.toResponse(findWarehouse(id));
    }

    @Transactional
    public WarehouseResponse create(WarehouseCreateRequest request) {
        String code = normalizeCode(request.code());
        if (code != null && warehouseRepository.existsByCode(code)) {
            throw new ConflictException("Mã kho '" + code + "' đã tồn tại trong hệ thống");
        }
        Warehouse warehouse =
                Warehouse.builder()
                        .code(code)
                        .name(request.name().trim())
                        .region(normalizeText(request.region()))
                        .province(normalizeText(request.province()))
                        .warehouseType(normalizeWarehouseType(request.warehouseType()))
                        .contactPhone(normalizeText(request.contactPhone()))
                        .location(request.location().trim())
                        .manager(resolveManager(request.managerId()))
                        .capacityTons(request.capacityTons())
                        .tempTargetC(request.tempTargetC())
                        .humidityTarget(request.humidityTarget())
                        .build();
        Warehouse saved = warehouseRepository.saveAndFlush(warehouse);
        syncManagerAssignment(saved);
        return warehouseMapper.toResponse(saved);
    }

    @Transactional
    public WarehouseResponse update(UUID id, WarehouseUpdateRequest request) {
        Warehouse warehouse = lockWarehouse(id);
        String code = normalizeCode(request.code());
        if (code != null && warehouseRepository.existsByCodeAndIdNot(code, id)) {
            throw new ConflictException("Mã kho '" + code + "' đã tồn tại trong hệ thống");
        }
        capacityValidationService.validateAllocation(
                request.capacityTons(), storageLocationRepository.sumCapacityTonsByWarehouseId(id));
        if (warehouseZoneRepository != null) {
            var allocatedZones = warehouseZoneRepository.sumActiveCapacityTonsByWarehouseId(id);
            if (allocatedZones != null && request.capacityTons().compareTo(allocatedZones) < 0) {
                throw new ConflictException(
                        "Không thể giảm sức chứa kho thấp hơn tổng sức chứa các khu vực đang hoạt động ("
                                + allocatedZones.stripTrailingZeros().toPlainString()
                                + " tấn)");
            }
        }
        warehouse.setManager(resolveManager(request.managerId()));
        warehouse.setCode(code);
        warehouse.setName(request.name().trim());
        warehouse.setRegion(normalizeText(request.region()));
        warehouse.setProvince(normalizeText(request.province()));
        warehouse.setWarehouseType(normalizeWarehouseType(request.warehouseType()));
        warehouse.setContactPhone(normalizeText(request.contactPhone()));
        warehouse.setLocation(request.location().trim());
        warehouse.setCapacityTons(request.capacityTons());
        warehouse.setTempTargetC(request.tempTargetC());
        warehouse.setHumidityTarget(request.humidityTarget());
        Warehouse saved = warehouseRepository.saveAndFlush(warehouse);
        syncManagerAssignment(saved);
        return warehouseMapper.toResponse(saved);
    }

    private void syncManagerAssignment(Warehouse warehouse) {
        if (assignmentRepository == null || warehouse.getManager() == null) return;
        var existing =
                assignmentRepository.findByUserIdAndWarehouseId(
                        warehouse.getManager().getId(), warehouse.getId());
        if (existing.isPresent()) {
            var current = existing.get();
            if (current.getAccessRole() != WarehouseUserAssignment.AccessRole.MANAGER) {
                current.setAccessRole(WarehouseUserAssignment.AccessRole.MANAGER);
                assignmentRepository.saveAndFlush(current);
            }
        } else {
            assignmentRepository.saveAndFlush(
                    WarehouseUserAssignment.builder()
                            .userId(warehouse.getManager().getId())
                            .warehouseId(warehouse.getId())
                            .accessRole(WarehouseUserAssignment.AccessRole.MANAGER)
                            .assignedBy("SYSTEM_MANAGER_SYNC")
                            .build());
        }
    }

    @Transactional
    public WarehouseResponse setActive(UUID id, boolean active) {
        Warehouse warehouse = lockWarehouse(id);
        if (!active) {
            if (stockBalanceRepository != null) {
                var stock = stockBalanceRepository.sumQuantityByWarehouse(id);
                if (stock != null && stock.signum() > 0) {
                    throw new ConflictException(
                            "Không thể ngừng hoạt động kho khi vẫn còn tồn kho ("
                                    + stock.stripTrailingZeros().toPlainString()
                                    + " kg). Hãy chuyển kho hoặc xuất hết trước.");
                }
            }
            if (stockReservationRepository != null) {
                var activeReservations =
                        stockReservationRepository.findByWarehouseIdAndStatusAndExpiresAtAfter(
                                id, StockReservation.Status.ACTIVE, Instant.now());
                if (activeReservations != null && !activeReservations.isEmpty()) {
                    throw new ConflictException(
                            "Không thể ngừng hoạt động kho khi vẫn còn "
                                    + activeReservations.size()
                                    + " giữ hàng đơn đang hiệu lực.");
                }
            }
            if (warehouseDocumentRepository != null) {
                long outgoingInTransit =
                        warehouseDocumentRepository.countByWarehouseIdAndStatus(
                                id, WarehouseDocument.Status.IN_TRANSIT);
                long incomingInTransit =
                        warehouseDocumentRepository.countByTargetWarehouseIdAndTypeAndStatus(
                                id,
                                WarehouseDocument.Type.TRANSFER,
                                WarehouseDocument.Status.IN_TRANSIT);
                if (outgoingInTransit > 0 || incomingInTransit > 0) {
                    throw new ConflictException(
                            "Không thể ngừng hoạt động kho khi đang có phiếu chuyển kho đang vận chuyển đi hoặc đến kho này.");
                }
            }
        }
        warehouse.setActive(active);
        return warehouseMapper.toResponse(warehouseRepository.saveAndFlush(warehouse));
    }

    // Both reads must describe the same snapshot while allocations are changing.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public WarehouseCapacityResponse getCapacity(UUID id) {
        Warehouse warehouse = findWarehouse(id);
        var allocated = storageLocationRepository.sumCapacityTonsByWarehouseId(id);
        return new WarehouseCapacityResponse(
                id,
                warehouse.getCapacityTons(),
                allocated,
                warehouse.getCapacityTons().subtract(allocated));
    }

    private Warehouse findWarehouse(UUID id) {
        return warehouseRepository
                .findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
    }

    private Warehouse lockWarehouse(UUID id) {
        return warehouseRepository
                .findByIdForUpdate(id)
                .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
    }

    private User resolveManager(UUID id) {
        if (id == null) return null;
        User manager =
                userRepository
                        .findById(id)
                        .orElseThrow(() -> new ResourceNotFoundException("Manager not found"));
        boolean eligible =
                manager.getRoles().stream()
                        .anyMatch(
                                role ->
                                        role.getName() == RoleName.WAREHOUSE
                                                || role.getName() == RoleName.ADMIN);
        if (!manager.isActive() || !eligible)
            throw new IllegalArgumentException(
                    "Manager must be an active warehouse staff member or admin");
        return manager;
    }

    private String normalizeCode(String code) {
        if (code == null || code.isBlank()) return null;
        return code.trim().toUpperCase(Locale.ROOT);
    }

    private String normalizeText(String value) {
        if (value == null || value.isBlank()) return null;
        return value.trim();
    }

    private String normalizeWarehouseType(String value) {
        if (value == null || value.isBlank()) return "COLD_HUB";
        String normalized = value.trim().toUpperCase(Locale.ROOT);
        return switch (normalized) {
            case "COLD_HUB", "REGIONAL_DEPOT", "TRANSIT", "AMBIENT" -> normalized;
            default -> throw new IllegalArgumentException(
                    "Loại kho không hợp lệ: " + value);
        };
    }
}
