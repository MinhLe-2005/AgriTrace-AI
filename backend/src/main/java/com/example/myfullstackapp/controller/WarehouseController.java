package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.*;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.StockBalance;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.entity.TraceabilityRecord;
import com.example.myfullstackapp.entity.WarehouseDocument;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.example.myfullstackapp.repository.WarehouseDocumentRepository;
import com.example.myfullstackapp.service.FarmerBatchEventStream;
import com.example.myfullstackapp.service.FarmerMediaStorageService;
import com.example.myfullstackapp.service.WarehouseAccessService;
import com.example.myfullstackapp.service.WarehouseService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.validation.Valid;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/warehouses")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('WAREHOUSE', 'ADMIN')")
public class WarehouseController {
    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private final WarehouseService warehouseService;

    @Autowired(required = false)
    private WarehouseAccessService accessService;

    @Autowired(required = false)
    private StockBalanceRepository stockBalanceRepository;

    @Autowired(required = false)
    private FarmerMediaStorageService mediaStorageService;

    @Autowired(required = false)
    private HarvestLotRepository harvestLotRepository;

    @Autowired(required = false)
    private TraceabilityRecordRepository traceabilityRecordRepository;

    @Autowired(required = false)
    private FarmerBatchEventStream batchEventStream;

    @Autowired(required = false)
    private ObjectMapper objectMapper;

    @Autowired(required = false)
    private ShipmentRepository shipmentRepository;

    @Autowired(required = false)
    private WarehouseDocumentRepository warehouseDocumentRepository;

    @Autowired(required = false)
    private StockReservationRepository stockReservationRepository;

    @Autowired(required = false)
    private OrderRepository orderRepository;

    public record WarehouseDestination(
            UUID id,
            String code,
            String name,
            String region,
            String province,
            String warehouseType,
            String location,
            BigDecimal capacityKg,
            BigDecimal usedCapacityKg,
            BigDecimal availableCapacityKg) {}

    public record DefectReportView(
            Long lotId,
            String lotCode,
            String productName,
            String farmName,
            double declaredKg,
            double receivedGoodKg,
            double damagedKg,
            String defectNote,
            String defectEvidenceUrl,
            String defectAckStatus,
            String defectAckNote,
            LocalDateTime defectAckAt,
            String defectResolutionNote,
            String defectResolvedBy,
            LocalDateTime defectResolvedAt) {}

    public record ResolveDefectRequest(String note) {}

    public record PickupShipmentView(
            Long id,
            String shipmentCode,
            String status,
            String driverName,
            String driverPhone,
            String vehicleNumber,
            String origin,
            String destination,
            String orderCodes,
            String productSummary,
            Double temperatureC,
            boolean handedOver,
            java.time.Instant estimatedArrival,
            java.time.Instant createdAt) {}

    @GetMapping("/destinations")
    @PreAuthorize("hasAnyRole('FARMER', 'DISTRIBUTOR', 'WAREHOUSE', 'ADMIN')")
    public ApiResponse<List<WarehouseDestination>> destinations() {
        List<WarehouseResponse> activeWarehouses =
                warehouseService.getAll().stream().filter(WarehouseResponse::active).toList();
        Map<UUID, BigDecimal> usedByWarehouse = new HashMap<>();
        if (stockBalanceRepository != null && !activeWarehouses.isEmpty()) {
            List<UUID> ids = activeWarehouses.stream().map(WarehouseResponse::id).toList();
            for (var sum : stockBalanceRepository.sumQuantityByWarehouseIds(ids)) {
                if (sum.getWarehouseId() != null && sum.getTotalKg() != null) {
                    usedByWarehouse.put(sum.getWarehouseId(), sum.getTotalKg());
                }
            }
        }
        return ApiResponse.ok(
                "Active warehouse destinations",
                activeWarehouses.stream()
                        .map(
                                warehouse -> {
                                    BigDecimal capacityKg =
                                            warehouse.capacityTons() != null
                                                    ? warehouse
                                                            .capacityTons()
                                                            .multiply(new BigDecimal("1000"))
                                                            .setScale(1, RoundingMode.HALF_UP)
                                                    : BigDecimal.ZERO;
                                    BigDecimal usedKg =
                                            usedByWarehouse
                                                    .getOrDefault(warehouse.id(), BigDecimal.ZERO)
                                                    .setScale(1, RoundingMode.HALF_UP);
                                    BigDecimal availKg =
                                            capacityKg
                                                    .subtract(usedKg)
                                                    .max(BigDecimal.ZERO)
                                                    .setScale(1, RoundingMode.HALF_UP);
                                    return new WarehouseDestination(
                                            warehouse.id(),
                                            warehouse.code(),
                                            warehouse.name(),
                                            warehouse.region(),
                                            warehouse.province(),
                                            warehouse.warehouseType(),
                                            warehouse.location(),
                                            capacityKg,
                                            usedKg,
                                            availKg);
                                })
                        .toList());
    }

    @PostMapping(value = "/{id}/evidence-uploads", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<FarmerMediaStorageService.StoredMediaResult>> uploadDefectEvidence(
            @PathVariable UUID id,
            @RequestParam("file") MultipartFile file,
            Authentication auth) {
        warehouseService.getById(id);
        if (mediaStorageService == null) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(ApiResponse.error("Dịch vụ lưu trữ ảnh bằng chứng chưa sẵn sàng."));
        }
        try {
            String actor = auth != null ? auth.getName() : "warehouse";
            var result = mediaStorageService.storeImage(file, actor, "warehouse-defect");
            return ResponseEntity.ok(ApiResponse.ok("Tải ảnh bằng chứng hàng lỗi thành công", result));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(ApiResponse.error(ex.getMessage()));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(ApiResponse.error("Không thể lưu ảnh bằng chứng: " + ex.getMessage()));
        }
    }

    @GetMapping("/{id}/pickup-shipments")
    @Transactional(readOnly = true)
    public ApiResponse<List<PickupShipmentView>> listPickupShipments(@PathVariable UUID id) {
        WarehouseResponse warehouse = warehouseService.getById(id);
        if (shipmentRepository == null) {
            return ApiResponse.ok("Pickup shipments", List.of());
        }
        String whNameLower =
                warehouse.name() == null ? "" : warehouse.name().trim().toLowerCase(Locale.ROOT);
        Set<String> reservedOrderCodes = new java.util.HashSet<>();
        if (stockReservationRepository != null && orderRepository != null) {
            List<Long> orderIds =
                    stockReservationRepository
                            .findByWarehouseIdOrderByCreatedAtDesc(
                                    id, org.springframework.data.domain.PageRequest.of(0, 100))
                            .stream()
                            .filter(r -> r.getStatus() == StockReservation.Status.ACTIVE)
                            .map(StockReservation::getOrderId)
                            .filter(java.util.Objects::nonNull)
                            .distinct()
                            .toList();
            if (!orderIds.isEmpty()) {
                for (var o : orderRepository.findAllById(orderIds)) {
                    if (o.getOrderCode() != null && !o.getOrderCode().isBlank()) {
                        reservedOrderCodes.add(o.getOrderCode().trim().toUpperCase(Locale.ROOT));
                    }
                }
            }
        }
        List<PickupShipmentView> items =
                shipmentRepository.findAllByOrderByCreatedAtDesc().stream()
                        .filter(
                                s ->
                                        "PREPARING".equalsIgnoreCase(s.getStatus())
                                                || "IN_TRANSIT".equalsIgnoreCase(s.getStatus()))
                        .filter(
                                s -> {
                                    if (id.equals(s.getOriginWarehouseId())) return true;
                                    if (s.getOrigin() != null
                                            && !whNameLower.isEmpty()
                                            && s.getOrigin()
                                                    .trim()
                                                    .toLowerCase(Locale.ROOT)
                                                    .contains(whNameLower)) {
                                        return true;
                                    }
                                    if (s.getOrderCodes() != null && !reservedOrderCodes.isEmpty()) {
                                        for (String part : s.getOrderCodes().split(",")) {
                                            if (reservedOrderCodes.contains(
                                                    part.trim().toUpperCase(Locale.ROOT))) {
                                                return true;
                                            }
                                        }
                                    }
                                    return false;
                                })
                        .map(
                                s -> {
                                    boolean handedOver =
                                            warehouseDocumentRepository != null
                                                    && warehouseDocumentRepository
                                                            .existsByHandoverShipmentIdAndTypeAndStatusNot(
                                                                    s.getId(),
                                                                    WarehouseDocument.Type.OUTBOUND,
                                                                    WarehouseDocument.Status
                                                                            .CANCELLED);
                                    return new PickupShipmentView(
                                            s.getId(),
                                            s.getShipmentCode(),
                                            s.getStatus(),
                                            s.getDriverName(),
                                            s.getDriverPhone(),
                                            s.getVehicleNumber(),
                                            s.getOrigin(),
                                            s.getDestination(),
                                            s.getOrderCodes(),
                                            s.getProductSummary(),
                                            s.getTemperatureC(),
                                            handedOver,
                                            s.getEstimatedArrival(),
                                            s.getCreatedAt());
                                })
                        .limit(12)
                        .toList();
        return ApiResponse.ok("Pickup shipments retrieved", items);
    }

    @GetMapping("/{id}/defect-reports")
    @Transactional(readOnly = true)
    public ApiResponse<List<DefectReportView>> listDefectReports(@PathVariable UUID id) {
        WarehouseResponse warehouse = warehouseService.getById(id);
        if (harvestLotRepository == null) {
            return ApiResponse.ok("Defect reports", List.of());
        }
        Set<String> balanceLotIds =
                stockBalanceRepository == null
                        ? Set.of()
                        : stockBalanceRepository
                                .findByWarehouseIdOrderByExpiryDateAscLotIdAscLocationIdAsc(id)
                                .stream()
                                .map(StockBalance::getLotId)
                                .collect(Collectors.toSet());
        String whNameLower = warehouse.name() == null ? "" : warehouse.name().trim().toLowerCase(Locale.ROOT);
        List<DefectReportView> reports =
                harvestLotRepository.findAllByOrderByCreatedAtDesc().stream()
                        .filter(lot -> lot.getDamagedKg() != null && lot.getDamagedKg() > 0)
                        .filter(
                                lot -> {
                                    if (id.equals(lot.getTargetWarehouseId())) return true;
                                    if (lot.getId() != null && balanceLotIds.contains(Long.toString(lot.getId())))
                                        return true;
                                    return lot.getTransportDestination() != null
                                            && !whNameLower.isEmpty()
                                            && lot.getTransportDestination()
                                                    .trim()
                                                    .toLowerCase(Locale.ROOT)
                                                    .equals(whNameLower);
                                })
                        .map(
                                lot -> {
                                    double declared = parseDouble(lot.getQty(), 0);
                                    double good = lot.getReceivedGoodKg() != null ? lot.getReceivedGoodKg() : 0;
                                    double damaged = lot.getDamagedKg() != null ? lot.getDamagedKg() : 0;
                                    if (declared <= 0) declared = good + damaged;
                                    String status =
                                            lot.getDefectAckStatus() != null && !lot.getDefectAckStatus().isBlank()
                                                    ? lot.getDefectAckStatus()
                                                    : "PENDING";
                                    return new DefectReportView(
                                            lot.getId(),
                                            lot.getCode(),
                                            lot.getProduct(),
                                            lot.getFarmName(),
                                            declared,
                                            good,
                                            damaged,
                                            lot.getDefectNote(),
                                            lot.getDefectEvidenceUrl(),
                                            status,
                                            lot.getDefectAckNote(),
                                            lot.getDefectAckAt(),
                                            lot.getDefectResolutionNote(),
                                            lot.getDefectResolvedBy(),
                                            lot.getDefectResolvedAt());
                                })
                        .sorted(
                                Comparator.comparingInt(
                                                (DefectReportView r) ->
                                                        "DISPUTED".equals(r.defectAckStatus())
                                                                ? 0
                                                                : ("PENDING".equals(r.defectAckStatus()) ? 1 : 2))
                                        .thenComparing(
                                                DefectReportView::lotId,
                                                Comparator.nullsLast(Comparator.reverseOrder())))
                        .toList();
        return ApiResponse.ok("Defect reports retrieved", reports);
    }

    @PostMapping("/{id}/defect-reports/{lotCode}/resolve")
    @Transactional
    public ResponseEntity<ApiResponse<DefectReportView>> resolveDefectReport(
            @PathVariable UUID id,
            @PathVariable String lotCode,
            @RequestBody(required = false) ResolveDefectRequest req,
            Authentication auth) {
        WarehouseResponse warehouse = warehouseService.getById(id);
        if (harvestLotRepository == null) {
            throw new ResourceNotFoundException("Không tìm thấy lô hàng");
        }
        HarvestLot lot =
                harvestLotRepository
                        .findByCodeIgnoreCase(lotCode.trim())
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lô " + lotCode));
        if (lot.getDamagedKg() == null || lot.getDamagedKg() <= 0) {
            return ResponseEntity.badRequest()
                    .body(ApiResponse.error("Lô " + lot.getCode() + " không có ghi nhận hàng lỗi."));
        }
        String note = req != null && req.note() != null ? req.note().trim() : "";
        if (note.isBlank()) {
            return ResponseEntity.badRequest()
                    .body(ApiResponse.error("Vui lòng nhập nội dung phản hồi chốt đối soát cho Nông trại."));
        }
        String actor = auth != null ? auth.getName() : "Thủ kho";
        lot.setDefectAckStatus("RESOLVED");
        lot.setDefectResolutionNote(note);
        lot.setDefectResolvedBy(actor);
        lot.setDefectResolvedAt(LocalDateTime.now());
        HarvestLot saved = harvestLotRepository.save(lot);

        appendResolutionTimeline(saved, warehouse.name(), actor, note);
        if (batchEventStream != null) {
            batchEventStream.broadcastBatchChanged(
                    saved,
                    "WAREHOUSE_DEFECT_RESOLVED",
                    "Kho " + warehouse.name() + " đã phản hồi & chốt đối soát hàng lỗi lô " + saved.getCode() + ": " + note,
                    "WAREHOUSE");
        }
        double declared = parseDouble(saved.getQty(), 0);
        double good = saved.getReceivedGoodKg() != null ? saved.getReceivedGoodKg() : 0;
        double damaged = saved.getDamagedKg() != null ? saved.getDamagedKg() : 0;
        if (declared <= 0) declared = good + damaged;
        return ResponseEntity.ok(
                ApiResponse.ok(
                        "Đã phản hồi & chốt đối soát biên bản hàng lỗi với Nông trại",
                        new DefectReportView(
                                saved.getId(),
                                saved.getCode(),
                                saved.getProduct(),
                                saved.getFarmName(),
                                declared,
                                good,
                                damaged,
                                saved.getDefectNote(),
                                saved.getDefectEvidenceUrl(),
                                saved.getDefectAckStatus(),
                                saved.getDefectAckNote(),
                                saved.getDefectAckAt(),
                                saved.getDefectResolutionNote(),
                                saved.getDefectResolvedBy(),
                                saved.getDefectResolvedAt())));
    }

    private void appendResolutionTimeline(HarvestLot lot, String warehouseName, String actor, String note) {
        if (traceabilityRecordRepository == null || objectMapper == null) return;
        try {
            traceabilityRecordRepository
                    .findByBatchCodeIgnoreCase(lot.getCode())
                    .ifPresent(
                            record -> {
                                try {
                                    List<Map<String, String>> timeline = new ArrayList<>();
                                    if (record.getTimelineJson() != null && !record.getTimelineJson().isBlank()) {
                                        timeline =
                                                objectMapper.readValue(
                                                        record.getTimelineJson(),
                                                        new TypeReference<List<Map<String, String>>>() {});
                                    }
                                    Map<String, String> entry = new LinkedHashMap<>();
                                    entry.put("stage", "Kho chốt đối soát hàng lỗi · " + warehouseName);
                                    entry.put("time", LocalDateTime.now().format(TS_FMT));
                                    entry.put("note", "Phản hồi từ " + actor + ": " + note);
                                    entry.put("badge", "Đã chốt đối soát");
                                    timeline.add(entry);
                                    record.setTimelineJson(objectMapper.writeValueAsString(timeline));
                                    traceabilityRecordRepository.save(record);
                                } catch (Exception ignored) {
                                }
                            });
        } catch (Exception ignored) {
        }
    }

    private double parseDouble(String raw, double fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        try {
            return Double.parseDouble(raw.trim().replace(",", "."));
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    @GetMapping
    public ApiResponse<List<WarehouseResponse>> getAll(Authentication auth) {
        List<WarehouseResponse> list = warehouseService.getAll();
        if (accessService != null && auth != null) {
            Set<UUID> allowed = accessService.scopedWarehouseIds(auth).orElse(null);
            if (allowed != null) {
                list = list.stream().filter(w -> allowed.contains(w.id())).toList();
            }
        }
        return ApiResponse.ok("Warehouses retrieved", list);
    }

    @GetMapping("/{id}")
    public ApiResponse<WarehouseResponse> getById(@PathVariable UUID id) {
        return ApiResponse.ok("Warehouse retrieved", warehouseService.getById(id));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<WarehouseResponse>> create(
            @Valid @RequestBody WarehouseCreateRequest request) {
        WarehouseResponse warehouse = warehouseService.create(request);
        var location =
                ServletUriComponentsBuilder.fromCurrentRequest()
                        .path("/{id}")
                        .buildAndExpand(warehouse.id())
                        .toUri();
        return ResponseEntity.created(location)
                .body(ApiResponse.ok("Warehouse created", warehouse));
    }

    @PutMapping("/{id}")
    public ApiResponse<WarehouseResponse> update(
            @PathVariable UUID id, @Valid @RequestBody WarehouseUpdateRequest request) {
        return ApiResponse.ok("Warehouse updated", warehouseService.update(id, request));
    }

    @PutMapping("/{id}/status")
    public ApiResponse<WarehouseResponse> setActive(
            @PathVariable UUID id, @Valid @RequestBody ActiveStatusRequest request) {
        return ApiResponse.ok(
                "Warehouse status updated", warehouseService.setActive(id, request.active()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deactivate(@PathVariable UUID id) {
        warehouseService.setActive(id, false);
    }

    @GetMapping("/{id}/capacity")
    public ApiResponse<WarehouseCapacityResponse> getCapacity(@PathVariable UUID id) {
        return ApiResponse.ok("Warehouse capacity retrieved", warehouseService.getCapacity(id));
    }
}
