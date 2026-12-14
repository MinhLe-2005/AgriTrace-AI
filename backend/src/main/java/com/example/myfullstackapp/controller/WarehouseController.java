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
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.example.myfullstackapp.repository.WarehouseDocumentRepository;
import com.example.myfullstackapp.repository.WarehouseOrderQuery;
import com.example.myfullstackapp.dto.distributor.OrderWarehousePreparation;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.service.FarmerBatchEventStream;
import com.example.myfullstackapp.service.FarmerMediaStorageService;
import com.example.myfullstackapp.service.WarehouseAccessService;
import com.example.myfullstackapp.service.WarehouseSecurityAuditService;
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

import java.io.IOException;
import java.io.InputStream;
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
    private static final long MAX_EVIDENCE_BYTES = 5L * 1024 * 1024;

    private final WarehouseService warehouseService;

    @Autowired(required = false)
    private WarehouseAccessService accessService;

    @Autowired(required = false)
    private WarehouseSecurityAuditService securityAuditService;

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

    @Autowired(required = false)
    private ProductRepository productRepository;

    @Autowired(required = false)
    private WarehouseOrderQuery warehouseOrderQuery;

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

    public record ResolveDefectRequest(
            String note, String evidenceUrl, String faultParty, String resolutionAction) {
        public ResolveDefectRequest(String note) {
            this(note, null, null, null);
        }

        public ResolveDefectRequest(String note, String evidenceUrl) {
            this(note, evidenceUrl, null, null);
        }
    }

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

    public record PendingOrderView(
            Long id,
            String orderCode,
            String lotCode,
            LocalDateTime createdAt,
            String receiverName,
            String receiverPhone,
            String receiverAddress,
            String productSummary,
            int itemCount,
            String deliverySlot,
            Long total,
            String status,
            String preparationStatus,
            String preparationWarehouses,
            boolean hasReservationInThisWarehouse,
            UUID activeReservationId,
            UUID packingDocumentId,
            String shipmentCode,
            String shipmentStatus,
            String shipmentDriverName,
            String shipmentVehicleNumber,
            Double shipmentTemperatureC,
            String stockAvailabilityHere,
            String suggestedWarehouses) {}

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
        String validationError = validateEvidenceImage(file);
        if (validationError != null) {
            return ResponseEntity.badRequest().body(ApiResponse.error(validationError));
        }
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

    private String validateEvidenceImage(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            return "Tệp ảnh bằng chứng không được để trống.";
        }
        if (file.getSize() > MAX_EVIDENCE_BYTES) {
            return "Dung lượng ảnh bằng chứng tối đa là 5MB.";
        }
        byte[] header = new byte[12];
        int bytesRead;
        try (InputStream in = file.getInputStream()) {
            bytesRead = in.readNBytes(header, 0, header.length);
        } catch (IOException ex) {
            return "Không thể đọc dữ liệu tệp ảnh bằng chứng.";
        }
        if (!hasValidImageMagicBytes(header, bytesRead)) {
            return "Tệp tải lên không đúng định dạng ảnh hợp lệ (chỉ hỗ trợ JPEG, PNG, GIF hoặc WebP).";
        }
        return null;
    }

    private boolean hasValidImageMagicBytes(byte[] header, int len) {
        // JPEG: FF D8 FF
        if (len >= 3
                && (header[0] & 0xFF) == 0xFF
                && (header[1] & 0xFF) == 0xD8
                && (header[2] & 0xFF) == 0xFF) {
            return true;
        }
        // PNG: 89 50 4E 47
        if (len >= 4
                && (header[0] & 0xFF) == 0x89
                && (header[1] & 0xFF) == 0x50
                && (header[2] & 0xFF) == 0x4E
                && (header[3] & 0xFF) == 0x47) {
            return true;
        }
        // GIF: 47 49 46 38 (GIF8)
        if (len >= 4
                && (header[0] & 0xFF) == 0x47
                && (header[1] & 0xFF) == 0x49
                && (header[2] & 0xFF) == 0x46
                && (header[3] & 0xFF) == 0x38) {
            return true;
        }
        // WebP: 52 49 46 46 .... 57 45 42 50 (RIFF....WEBP)
        return len >= 12
                && (header[0] & 0xFF) == 0x52
                && (header[1] & 0xFF) == 0x49
                && (header[2] & 0xFF) == 0x46
                && (header[3] & 0xFF) == 0x46
                && (header[8] & 0xFF) == 0x57
                && (header[9] & 0xFF) == 0x45
                && (header[10] & 0xFF) == 0x42
                && (header[11] & 0xFF) == 0x50;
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

    @GetMapping("/{id}/pending-orders")
    @Transactional(readOnly = true)
    public ApiResponse<List<PendingOrderView>> listPendingOrders(@PathVariable UUID id) {
        warehouseService.getById(id);
        if (orderRepository == null) {
            return ApiResponse.ok("Pending orders", List.of());
        }
        List<Order> openOrders =
                orderRepository
                        .findByStatusInOrderByCreatedAtDesc(
                                List.of("PENDING", "CONFIRMED", "PAID", "PROCESSING", "SHIPPING"),
                                org.springframework.data.domain.PageRequest.of(0, 50))
                        .getContent();
        if (openOrders.isEmpty()) {
            return ApiResponse.ok("Pending orders retrieved", List.of());
        }

        List<String> orderCodes =
                openOrders.stream()
                        .map(Order::getOrderCode)
                        .filter(c -> c != null && !c.isBlank())
                        .toList();

        Map<String, OrderWarehousePreparation> prepMap =
                warehouseOrderQuery != null && !orderCodes.isEmpty()
                        ? warehouseOrderQuery.preparation(orderCodes)
                        : Map.of();

        Map<Long, UUID> activeReservationByOrderId = new HashMap<>();
        Map<UUID, Long> orderIdByReservationId = new HashMap<>();
        if (stockReservationRepository != null) {
            for (var r :
                    stockReservationRepository.findByWarehouseIdOrderByCreatedAtDesc(
                            id, org.springframework.data.domain.PageRequest.of(0, 200))) {
                if (r.getOrderId() != null) {
                    orderIdByReservationId.put(r.getId(), r.getOrderId());
                }
                if (r.getOrderId() != null
                        && r.getStatus() == StockReservation.Status.ACTIVE
                        && r.getExpiresAt() != null
                        && r.getExpiresAt().isAfter(java.time.Instant.now())) {
                    activeReservationByOrderId.putIfAbsent(r.getOrderId(), r.getId());
                }
            }
        }
        Map<Long, UUID> packingDocByOrderId = new HashMap<>();
        if (warehouseDocumentRepository != null && !orderIdByReservationId.isEmpty()) {
            for (var d :
                    warehouseDocumentRepository.findByWarehouseIdAndTypeOrderByCreatedAtDesc(
                            id,
                            WarehouseDocument.Type.OUTBOUND,
                            org.springframework.data.domain.PageRequest.of(0, 200))) {
                if (d.getStatus() == WarehouseDocument.Status.CONFIRMED
                        && d.getReservationId() != null) {
                    Long oid = orderIdByReservationId.get(d.getReservationId());
                    if (oid != null) {
                        packingDocByOrderId.putIfAbsent(oid, d.getId());
                    }
                }
            }
        }

        Map<String, Shipment> shipmentByOrderCode = new HashMap<>();
        if (shipmentRepository != null) {
            for (var s : shipmentRepository.findAllByOrderByCreatedAtDesc()) {
                if ("CANCELLED".equalsIgnoreCase(s.getStatus())) continue;
                if (s.getOrderCodes() != null && !s.getOrderCodes().isBlank()) {
                    for (String part : s.getOrderCodes().split(",")) {
                        String key = part.trim().toUpperCase(Locale.ROOT);
                        if (!key.isEmpty()) {
                            shipmentByOrderCode.putIfAbsent(key, s);
                        }
                    }
                }
            }
        }

        // Build per-warehouse available product key index across all active warehouses
        Map<UUID, String> activeWarehouseNames = new LinkedHashMap<>();
        for (var w : warehouseService.getAll()) {
            if (w.active()) {
                activeWarehouseNames.put(w.id(), w.name());
            }
        }
        Map<String, String> productNameBySkuKey = new HashMap<>();
        if (productRepository != null) {
            for (var p : productRepository.findAll()) {
                if (p.getId() != null && p.getName() != null && !p.getName().isBlank()) {
                    String skuKey = "sku:" + p.getId().trim().toLowerCase(Locale.ROOT);
                    productNameBySkuKey.put(skuKey, p.getName().trim().toLowerCase(Locale.ROOT));
                }
            }
        }
        Map<UUID, Set<String>> stockKeysByWarehouse = new HashMap<>();
        if (stockBalanceRepository != null) {
            java.time.LocalDate today = com.example.myfullstackapp.service.InventoryService.today();
            for (var b :
                    stockBalanceRepository
                            .findByQuantityKgGreaterThanOrderByExpiryDateAscReceivedAtAsc(
                                    BigDecimal.ZERO)) {
                if (b.isHeld()) continue;
                if (b.getExpiryDate() != null && b.getExpiryDate().isBefore(today)) continue;
                if (!activeWarehouseNames.containsKey(b.getWarehouseId())) continue;
                if (b.getProductId() == null || b.getProductId().isBlank()) continue;
                String rawKey = b.getProductId().trim().toLowerCase(Locale.ROOT);
                Set<String> keys =
                        stockKeysByWarehouse.computeIfAbsent(
                                b.getWarehouseId(), k -> new java.util.HashSet<>());
                keys.add(rawKey);
                if (rawKey.startsWith("sku:")) {
                    keys.add(rawKey.substring(4));
                    String mappedName = productNameBySkuKey.get(rawKey);
                    if (mappedName != null) keys.add(mappedName);
                } else {
                    keys.add("sku:" + rawKey);
                }
            }
        }
        Set<String> keysHere = stockKeysByWarehouse.getOrDefault(id, Set.of());

        List<PendingOrderView> result =
                openOrders.stream()
                        .filter(
                                o -> {
                                    String st =
                                            o.getStatus() == null
                                                    ? ""
                                                    : o.getStatus().trim().toUpperCase(Locale.ROOT);
                                    if (!"SHIPPING".equals(st)) return true;
                                    // Keep SHIPPING orders only if they actually have warehouse preparation/reservation
                                    boolean hasResHere =
                                            o.getId() != null
                                                    && activeReservationByOrderId.containsKey(
                                                            o.getId());
                                    OrderWarehousePreparation prep =
                                            o.getOrderCode() == null
                                                    ? null
                                                    : prepMap.get(o.getOrderCode());
                                    return hasResHere || prep != null;
                                })
                        .map(
                                o -> {
                                    String code = o.getOrderCode();
                                    OrderWarehousePreparation prep =
                                            code == null ? null : prepMap.get(code);
                                    String prepStatus =
                                            prep != null && prep.status() != null
                                                    ? prep.status().name()
                                                    : "NOT_PREPARED";
                                    String prepWhNames =
                                            prep != null && prep.warehouses() != null
                                                    ? prep.warehouses().stream()
                                                            .map(OrderWarehousePreparation.WarehouseRef::name)
                                                            .filter(n -> n != null && !n.isBlank())
                                                            .distinct()
                                                            .collect(Collectors.joining(", "))
                                                    : null;
                                    UUID activeResId =
                                            o.getId() == null
                                                    ? null
                                                    : activeReservationByOrderId.get(o.getId());
                                    UUID packingDocId =
                                            o.getId() == null
                                                    ? null
                                                    : packingDocByOrderId.get(o.getId());
                                    Shipment sh =
                                            code == null
                                                    ? null
                                                    : shipmentByOrderCode.get(
                                                            code.trim().toUpperCase(Locale.ROOT));
                                    List<OrderItem> items = o.getItems() == null ? List.of() : o.getItems();
                                    String productSummary =
                                            items.stream()
                                                    .map(OrderItem::getName)
                                                    .filter(n -> n != null && !n.isBlank())
                                                    .collect(Collectors.joining(", "));
                                    int matchedHere = 0;
                                    Set<String> suggestedWhNames = new java.util.LinkedHashSet<>();
                                    for (OrderItem item : items) {
                                        if (itemMatchesStock(item, keysHere)) {
                                            matchedHere++;
                                        } else {
                                            for (var entry : activeWarehouseNames.entrySet()) {
                                                if (entry.getKey().equals(id)) continue;
                                                Set<String> otherKeys =
                                                        stockKeysByWarehouse.getOrDefault(
                                                                entry.getKey(), Set.of());
                                                if (itemMatchesStock(item, otherKeys)) {
                                                    suggestedWhNames.add(entry.getValue());
                                                }
                                            }
                                        }
                                    }
                                    String stockAvailHere =
                                            items.isEmpty() || matchedHere == 0
                                                    ? "NONE"
                                                    : (matchedHere >= items.size()
                                                            ? "FULL"
                                                            : "PARTIAL");
                                    String suggested =
                                            suggestedWhNames.isEmpty()
                                                    ? null
                                                    : String.join(", ", suggestedWhNames);
                                    return new PendingOrderView(
                                            o.getId(),
                                            code,
                                            o.getLotCode(),
                                            o.getCreatedAt(),
                                            o.getReceiverName(),
                                            o.getReceiverPhone(),
                                            o.getReceiverAddress(),
                                            productSummary,
                                            items.size(),
                                            o.getDeliverySlot(),
                                            o.getTotal(),
                                            o.getStatus(),
                                            prepStatus,
                                            prepWhNames,
                                            activeResId != null,
                                            activeResId,
                                            packingDocId,
                                            sh != null ? sh.getShipmentCode() : o.getShipmentCode(),
                                            sh != null ? sh.getStatus() : null,
                                            sh != null ? sh.getDriverName() : o.getDriverName(),
                                            sh != null ? sh.getVehicleNumber() : null,
                                            sh != null ? sh.getTemperatureC() : null,
                                            stockAvailHere,
                                            suggested);
                                })
                        .sorted(
                                Comparator.comparingInt(
                                                (PendingOrderView v) -> {
                                                    if (v.hasReservationInThisWarehouse()) return 0;
                                                    if ("FULL".equals(v.stockAvailabilityHere())) return 1;
                                                    if ("PARTIAL".equals(v.stockAvailabilityHere())) return 2;
                                                    return 3;
                                                })
                                        .thenComparing(
                                                PendingOrderView::createdAt,
                                                Comparator.nullsLast(Comparator.reverseOrder())))
                        .toList();
        return ApiResponse.ok("Pending orders retrieved", result);
    }

    private boolean itemMatchesStock(OrderItem item, Set<String> availableKeys) {
        if (item == null || availableKeys == null || availableKeys.isEmpty()) return false;
        if (item.getProductId() != null && !item.getProductId().isBlank()) {
            String pid = item.getProductId().trim().toLowerCase(Locale.ROOT);
            if (availableKeys.contains(pid) || availableKeys.contains("sku:" + pid)) return true;
        }
        if (item.getLegacyStockName() != null && !item.getLegacyStockName().isBlank()) {
            if (availableKeys.contains(item.getLegacyStockName().trim().toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        if (item.getName() != null && !item.getName().isBlank()) {
            if (availableKeys.contains(item.getName().trim().toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        return false;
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
        String rawNote = req != null && req.note() != null ? req.note().trim() : "";
        if (rawNote.isBlank()) {
            return ResponseEntity.badRequest()
                    .body(ApiResponse.error("Vui lòng nhập nội dung phản hồi chốt đối soát cho Nông trại."));
        }
        String faultLabel = req != null && req.faultParty() != null ? req.faultParty().trim() : "";
        String actionLabel =
                req != null && req.resolutionAction() != null ? req.resolutionAction().trim() : "";
        StringBuilder composed = new StringBuilder();
        if (!faultLabel.isBlank() || !actionLabel.isBlank()) {
            composed.append("[");
            if (!faultLabel.isBlank()) {
                composed.append("Nguyên nhân: ").append(faultLabel);
            }
            if (!faultLabel.isBlank() && !actionLabel.isBlank()) {
                composed.append(" · ");
            }
            if (!actionLabel.isBlank()) {
                composed.append("Phương án: ").append(actionLabel);
            }
            composed.append("] ");
        }
        composed.append(rawNote);
        String note = composed.toString();
        String actor = auth != null ? auth.getName() : "Thủ kho";
        lot.setDefectAckStatus("RESOLVED");
        lot.setDefectResolutionNote(note);
        if (req != null && req.evidenceUrl() != null && !req.evidenceUrl().isBlank()) {
            lot.setDefectEvidenceUrl(req.evidenceUrl().trim());
        }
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
            @Valid @RequestBody WarehouseCreateRequest request, Authentication auth) {
        WarehouseResponse warehouse = warehouseService.create(request);
        recordAudit(
                warehouse != null ? warehouse.id() : null,
                auth,
                "WAREHOUSE_CREATE",
                "Tạo kho mới: "
                        + (warehouse != null && warehouse.name() != null
                                ? warehouse.name()
                                : request.name()));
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
            @PathVariable UUID id,
            @Valid @RequestBody WarehouseUpdateRequest request,
            Authentication auth) {
        WarehouseResponse updated = warehouseService.update(id, request);
        recordAudit(
                id,
                auth,
                "WAREHOUSE_UPDATE",
                "Cập nhật thông tin kho: "
                        + (updated != null && updated.name() != null
                                ? updated.name()
                                : request.name()));
        return ApiResponse.ok("Warehouse updated", updated);
    }

    @PutMapping("/{id}/status")
    public ApiResponse<WarehouseResponse> setActive(
            @PathVariable UUID id,
            @Valid @RequestBody ActiveStatusRequest request,
            Authentication auth) {
        WarehouseResponse updated = warehouseService.setActive(id, request.active());
        recordAudit(
                id,
                auth,
                "WAREHOUSE_STATUS_CHANGE",
                Boolean.TRUE.equals(request.active())
                        ? "Kích hoạt lại kho"
                        : "Tạm ngưng hoạt động kho");
        return ApiResponse.ok("Warehouse status updated", updated);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deactivate(@PathVariable UUID id, Authentication auth) {
        warehouseService.setActive(id, false);
        recordAudit(id, auth, "WAREHOUSE_STATUS_CHANGE", "Ngưng kích hoạt kho");
    }

    private void recordAudit(UUID warehouseId, Authentication auth, String action, String detail) {
        if (securityAuditService == null) return;
        String actor = auth != null ? auth.getName() : "system";
        securityAuditService.recordCurrentRequest(warehouseId, actor, action, "ALLOW", detail);
    }

    @GetMapping("/{id}/capacity")
    public ApiResponse<WarehouseCapacityResponse> getCapacity(@PathVariable UUID id) {
        return ApiResponse.ok("Warehouse capacity retrieved", warehouseService.getCapacity(id));
    }
}
