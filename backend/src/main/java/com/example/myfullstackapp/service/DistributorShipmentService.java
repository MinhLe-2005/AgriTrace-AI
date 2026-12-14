package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.*;
import com.example.myfullstackapp.event.DistributorShipmentChanged;
import com.example.myfullstackapp.entity.DistributorNotificationType;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.ShipmentReceipt;
import com.example.myfullstackapp.entity.ShipmentTrackingEvent;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.OrderItemFulfillmentStatus;
import com.example.myfullstackapp.entity.OrderStatusRules;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.entity.ShipmentItem;
import com.example.myfullstackapp.entity.ShipmentItemStatus;
import com.example.myfullstackapp.entity.StockBalance;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.entity.WarehouseDocument;
import com.example.myfullstackapp.entity.WarehouseDocumentLine;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.OrderItemRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.repository.ShipmentItemRepository;
import com.example.myfullstackapp.repository.ShipmentReceiptRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.ShipmentTrackingEventRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StockMovementRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.WarehouseDocumentLineRepository;
import com.example.myfullstackapp.repository.WarehouseLotQuery;
import com.example.myfullstackapp.repository.WarehouseRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class DistributorShipmentService {
    private static final Set<String> VALID_STATUSES = Set.of("PREPARING", "IN_TRANSIT", "DELIVERED", "RECEIVED", "CANCELLED");
    private static final Set<String> VALID_TRACKING_STATUSES = Set.of("ON_SCHEDULE", "DELAYED", "INCIDENT");
    private static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Bangkok");
    private static final double GPS_DUPLICATE_DISTANCE_METERS = 15;
    private static final Duration GPS_DUPLICATE_WINDOW = Duration.ofMinutes(2);

    private final ShipmentRepository shipmentRepository;
    private final ShipmentTrackingEventRepository trackingEventRepository;
    private final DistributorShipmentChatService shipmentChatService;
    private final ShipmentReceiptRepository shipmentReceiptRepository;
    private final OrderRepository orderRepository;
    private final HarvestLotRepository harvestLotRepository;
    private final ApplicationEventPublisher events;
    private final DistributorNotificationService notificationService;
    private final com.example.myfullstackapp.repository.WarehouseOrderQuery warehouseOrders;
    private final com.example.myfullstackapp.repository.WarehouseDocumentRepository warehouseDocuments;
    private final WarehouseRepository warehouses;
    private final WarehouseLotQuery warehouseLots;
    private final StockMovementRepository movements;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private LoyaltyService loyaltyService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ShipmentItemRepository shipmentItemRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private OrderItemRepository orderItemRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private StockReservationRepository stockReservationRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private WarehouseDocumentLineRepository warehouseDocumentLineRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private StockBalanceRepository stockBalanceRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ProductRepository productRepository;

    @org.springframework.context.annotation.Lazy
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private DistributorQrService distributorQrService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private CodReconciliationService codReconciliationService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ColdChainIncidentService coldChainIncidentService;


    @Transactional
    public void recordWarehouseHandover(Shipment shipment, String warehouseName, String reference,
            List<String> lotCodes) {
        if ((shipment.getLotCode() == null || shipment.getLotCode().isBlank()) && !lotCodes.isEmpty()) {
            shipment.setLotCode(lotCodes.getFirst());
        }
        String note = "Kho " + warehouseName + " đã bàn giao hàng cho tài xế (Biên bản " + reference + ").";
        recordEvent(shipment, warehouseName, shipment.getTemperatureC(), null, null, null, null,
                shipment.getStatus(), note, Instant.now());
        notifyDistributorShipmentUpdated(shipment, note);
        publishChange(shipment);
    }

    @Transactional
    public void recordWarehouseReceipt(Shipment shipment, String warehouseName, String note) {
        if ("RECEIVED".equals(shipment.getStatus()) || "CANCELLED".equals(shipment.getStatus())) return;
        Instant now = Instant.now();
        shipment.setStatus("RECEIVED");
        if (shipment.getActualArrival() == null) shipment.setActualArrival(now);
        recordEvent(shipment, warehouseName, shipment.getTemperatureC(), null, null, null, null,
                "RECEIVED", note, now);
        notifyDistributorShipmentUpdated(shipment, note);
        publishChange(shipment);
    }

    @Transactional
    public void recordPlannedWarehouseReceipt(Shipment shipment, String warehouseName, BigDecimal quantity, UUID receiptId) {
        var received = shipment.getReceivedQuantityKg().add(quantity);
        shipment.setReceivedQuantityKg(received);
        var planned = shipment.getPlannedQuantityKg();
        String note = "Kho đã nhận " + received.stripTrailingZeros().toPlainString() + "/"
                + planned.stripTrailingZeros().toPlainString()
                + " kg theo phiếu " + receiptId + ".";
        if (received.compareTo(planned) == 0) {
            recordWarehouseReceipt(shipment, warehouseName, note);
        } else {
            BigDecimal shortage = planned.subtract(received);
            String shortageNote = note + " Còn thiếu " + shortage.stripTrailingZeros().toPlainString() + " kg so với kế hoạch.";
            recordEvent(shipment, warehouseName, shipment.getTemperatureC(), null, null, null, null,
                    shipment.getStatus(), shortageNote, Instant.now());
            notifyDistributorShipmentUpdated(shipment, shortageNote);
            publishChange(shipment);
        }
    }

    @Transactional
    public ShipmentResponse reconcileShortage(String shipmentCode, String reason, String actorEmail, boolean canAccessAll) {
        Shipment shipment = shipmentRepository.findByCodeForUpdate(shipmentCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy chuyến vận chuyển"));
        requireShipmentAccess(shipment, actorEmail, canAccessAll);
        if ("RECEIVED".equals(shipment.getStatus()) || "CANCELLED".equals(shipment.getStatus())) {
            throw new ConflictException("Chuyến hàng đã đóng ở trạng thái " + shipment.getStatus() + ".");
        }
        String cleanReason = optionalText(reason);
        if (cleanReason == null) {
            throw new IllegalArgumentException("Vui lòng nhập lý do đối soát hao hụt/thiếu hàng.");
        }
        Instant now = Instant.now();
        if (shipment.getPlannedQuantityKg() == null || shipment.getReceivedQuantityKg() == null) {
            WarehouseDocument transferDoc = warehouseDocuments
                    .findFirstByHandoverShipmentIdAndTypeAndStatusNot(
                            shipment.getId(), WarehouseDocument.Type.TRANSFER, WarehouseDocument.Status.CANCELLED)
                    .orElse(null);
            if (transferDoc == null) {
                throw new ConflictException("Chuyến hàng này không theo dõi khối lượng kế hoạch.");
            }
            if (transferDoc.getStatus() != WarehouseDocument.Status.IN_TRANSIT) {
                throw new ConflictException("Phiếu chuyển kho không ở trạng thái đang vận chuyển.");
            }
            BigDecimal planned = transferDoc.getLines().stream()
                    .map(WarehouseDocumentLine::getQuantityKg)
                    .filter(Objects::nonNull)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal received = transferDoc.getLines().stream()
                    .map(WarehouseDocumentLine::getReceivedQuantityKg)
                    .filter(Objects::nonNull)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            if (received.compareTo(planned) >= 0) {
                throw new ConflictException("Chuyến chuyển kho đã nhận đủ khối lượng kế hoạch.");
            }
            BigDecimal shortage = planned.subtract(received);
            transferDoc.setStatus(WarehouseDocument.Status.RECEIVED);
            transferDoc.setReceivedAt(now);
            transferDoc.setReceivedBy(actorEmail);
            transferDoc.setReceivingNote(cleanReason);
            warehouseDocuments.saveAndFlush(transferDoc);
            shipment.setStatus(received.signum() > 0 ? "RECEIVED" : "CANCELLED");
            if (shipment.getActualArrival() == null) shipment.setActualArrival(now);
            Shipment saved = shipmentRepository.save(shipment);
            String note = "Đối soát đóng chuyến chuyển kho thiếu " + shortage.stripTrailingZeros().toPlainString()
                    + " kg (thực nhận " + received.stripTrailingZeros().toPlainString()
                    + " kg). Lý do: " + cleanReason + " — xác nhận bởi " + actorEmail + ".";
            recordEvent(saved, saved.getDestination(), saved.getTemperatureC(), null, null, null, null,
                    saved.getStatus(), note, now);
            notifyDistributorShipmentUpdated(saved, note);
            publishLotSync(saved, saved.getStatus(), saved.getDestination(), saved.getTemperatureC(),
                    null, note, actorEmail);
            publishChange(saved);
            return toResponse(saved);
        }
        if (shipment.getReceivedQuantityKg().compareTo(shipment.getPlannedQuantityKg()) >= 0) {
            throw new ConflictException("Chuyến hàng đã nhận đủ khối lượng kế hoạch.");
        }
        BigDecimal shortage = shipment.getPlannedQuantityKg().subtract(shipment.getReceivedQuantityKg());
        shipment.setPlannedQuantityKg(shipment.getReceivedQuantityKg().signum() > 0
                ? shipment.getReceivedQuantityKg() : shipment.getPlannedQuantityKg());
        shipment.setStatus(shipment.getReceivedQuantityKg().signum() > 0 ? "RECEIVED" : "CANCELLED");
        if (shipment.getActualArrival() == null) shipment.setActualArrival(now);
        Shipment saved = shipmentRepository.save(shipment);
        String note = "Đối soát đóng chuyến thiếu " + shortage.stripTrailingZeros().toPlainString()
                + " kg (thực nhận " + saved.getReceivedQuantityKg().stripTrailingZeros().toPlainString()
                + " kg). Lý do: " + cleanReason + " — xác nhận bởi " + actorEmail + ".";
        recordEvent(saved, saved.getDestination(), saved.getTemperatureC(), null, null, null, null,
                saved.getStatus(), note, now);
        notifyDistributorShipmentUpdated(saved, note);
        publishLotSync(saved, saved.getStatus(), saved.getDestination(), saved.getTemperatureC(),
                null, note, actorEmail);
        publishChange(saved);
        return toResponse(saved);
    }

    @Transactional(readOnly = true)
    public DistributorDashboardResponse dashboard(String actorEmail, boolean isAdmin) {
        List<Shipment> shipments = visibleShipments(actorEmail, isAdmin, null);
        LocalDate today = LocalDate.now(BUSINESS_ZONE);
        YearMonth currentMonth = YearMonth.from(today);
        long deliveredToday = shipments.stream()
                .filter(shipment -> shipment.getActualArrival() != null)
                .filter(shipment -> shipment.getActualArrival().atZone(BUSINESS_ZONE).toLocalDate().equals(today))
                .filter(shipment -> "DELIVERED".equals(shipment.getStatus()) || "RECEIVED".equals(shipment.getStatus()))
                .count();
        long deliveredThisMonth = shipments.stream()
                .filter(shipment -> shipment.getActualArrival() != null)
                .filter(shipment -> YearMonth.from(shipment.getActualArrival().atZone(BUSINESS_ZONE)).equals(currentMonth))
                .filter(shipment -> "DELIVERED".equals(shipment.getStatus()) || "RECEIVED".equals(shipment.getStatus()))
                .count();
        OptionalDouble calculatedAverageTemperature = shipments.stream()
                .filter(shipment -> "IN_TRANSIT".equals(shipment.getStatus()))
                .map(Shipment::getTemperatureC)
                .filter(Objects::nonNull)
                .mapToDouble(Double::doubleValue)
                .average();
        Double averageTemperature = calculatedAverageTemperature.isPresent() ? calculatedAverageTemperature.getAsDouble() : null;
        return new DistributorDashboardResponse(
                shipments.stream().filter(shipment -> "IN_TRANSIT".equals(shipment.getStatus())).count(),
                shipments.stream().filter(shipment -> "PREPARING".equals(shipment.getStatus())).count(),
                deliveredToday,
                shipments.stream().filter(shipment -> "DELIVERED".equals(shipment.getStatus())).count(),
                averageTemperature,
                pendingDeliveryOrders(actorEmail, isAdmin),
                deliveredThisMonth,
                shipments.stream()
                        .filter(shipment -> "IN_TRANSIT".equals(shipment.getStatus()))
                        .filter(shipment -> shipment.getEstimatedArrival() != null && shipment.getEstimatedArrival().isBefore(Instant.now()))
                        .count(),
                expiringLots(shipments, today)
        );
    }

    @Transactional(readOnly = true)
    public List<ShipmentResponse> list(String actorEmail, boolean isAdmin, String status) {
        var shipments = visibleShipments(actorEmail, isAdmin, status);
        var preparation = warehouseOrders.preparation(shipments.stream()
                .flatMap(shipment -> splitCodes(shipment.getOrderCodes()).stream()).distinct().toList());
        return shipments.stream().map(shipment -> toResponse(shipment, preparation)).toList();
    }

    @Transactional(readOnly = true)
    public List<ShipmentResponse> history(String actorEmail, boolean isAdmin) {
        return visibleShipments(actorEmail, isAdmin, null).stream()
                .filter(shipment -> "DELIVERED".equals(shipment.getStatus()) || "RECEIVED".equals(shipment.getStatus()))
                .sorted(Comparator.comparing(Shipment::getActualArrival, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(this::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<DistributorProductResponse> products(String actorEmail, boolean isAdmin) {
        if (shipmentItemRepository == null) return List.of();
        return shipmentItemRepository.findVisibleForDistributorProducts(actorEmail, isAdmin).stream()
                .map(si -> {
                    OrderItem oi = si.getOrderItem();
                    Order order = oi == null ? null : oi.getOrder();
                    Shipment s = si.getShipment();
                    Warehouse wh = si.getSourceWarehouse();
                    String lotCode = si.getLotCode();
                    String expiryDate = lotCode == null || lotCode.isBlank()
                            ? null
                            : harvestLotRepository.findByCodeIgnoreCase(lotCode.trim())
                                    .map(HarvestLot::getExpiryDate)
                                    .orElse(null);
                    String fulfillmentStatus = oi != null && oi.getFulfillmentStatus() != null
                            ? oi.getFulfillmentStatus().name()
                            : OrderItemFulfillmentStatus.PENDING_WAREHOUSE.name();
                    return new DistributorProductResponse(
                            si.getProductId(),
                            oi != null ? oi.getName() : "Sản phẩm",
                            lotCode,
                            s != null ? s.getShipmentCode() : null,
                            order != null ? order.getOrderCode() : null,
                            fulfillmentStatus,
                            si.getItemStatus().name(),
                            resolveTemperatureRequirement(si.getProductId()),
                            expiryDate,
                            wh != null ? wh.getName() : (s != null ? s.getOrigin() : null),
                            resolveTraceabilityUrl(lotCode, si.getQrCode()),
                            oi != null ? oi.getOrigin() : null,
                            oi != null ? oi.getCert() : null,
                            si.getPlannedQuantity(),
                            si.getUnit()
                    );
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public ShipmentResponse get(String shipmentCode, String actorEmail, boolean isAdmin) {
        return toResponse(findVisibleShipment(shipmentCode, actorEmail, isAdmin));
    }

    @Transactional(readOnly = true)
    public List<ShipmentItemResponse> items(String shipmentCode, String actorEmail, boolean isAdmin) {
        Shipment shipment = findVisibleShipment(shipmentCode, actorEmail, isAdmin);
        if (shipmentItemRepository == null) return List.of();
        List<ShipmentItem> items = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipment.getId());
        if (items.isEmpty()) return List.of();
        Map<Long, WarehouseDocumentLine> lineByShipmentItemId = new HashMap<>();
        if (warehouseDocumentLineRepository != null) {
            List<Long> ids = items.stream().map(ShipmentItem::getId).toList();
            for (WarehouseDocumentLine line : warehouseDocumentLineRepository.findWithDocumentByShipmentItemIds(ids)) {
                if (line.getShipmentItem() != null) {
                    lineByShipmentItemId.putIfAbsent(line.getShipmentItem().getId(), line);
                }
            }
        }
        return items.stream().map(item -> {
            WarehouseDocumentLine line = lineByShipmentItemId.get(item.getId());
            WarehouseDocument doc = line == null ? null : line.getDocument();
            OrderItem oi = item.getOrderItem();
            Order order = oi == null ? null : oi.getOrder();
            Warehouse wh = item.getSourceWarehouse();
            String temperatureRequirement = resolveTemperatureRequirement(item.getProductId());
            String traceabilityUrl = resolveTraceabilityUrl(item.getLotCode(), item.getQrCode());
            return new ShipmentItemResponse(
                    item.getId(),
                    order == null ? null : order.getId(),
                    order == null ? null : order.getOrderCode(),
                    oi == null ? null : oi.getId(),
                    item.getProductId(),
                    oi == null ? null : oi.getName(),
                    wh == null ? null : wh.getId(),
                    wh == null ? null : wh.getName(),
                    item.getLotCode(),
                    item.getQrCode(),
                    item.getScannedQrCode(),
                    item.getPlannedQuantity(),
                    item.getReceivedQuantity(),
                    item.getDamagedQuantity(),
                    item.getReturnedQuantity(),
                    item.getUnit(),
                    item.getItemStatus().name(),
                    item.getIssueNote(),
                    item.getProofPhotoUrl(),
                    item.getReceivedAt(),
                    temperatureRequirement,
                    traceabilityUrl,
                    doc == null ? null : doc.getId(),
                    line == null ? null : line.getId(),
                    doc == null ? null : doc.getReservationId(),
                    doc == null ? null : doc.getHandoverReference(),
                    doc == null ? null : doc.getHandedOverAt()
            );
        }).toList();
    }

    @Transactional(readOnly = true)    public OrderFulfillmentResponse orderFulfillment(String orderCode, String actorEmail, boolean isAdmin) {
        String cleanCode = orderCode == null ? "" : orderCode.trim();
        Order order = orderRepository.findByOrderCode(cleanCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng"));
        boolean hasVisibleItem = shipmentItemRepository != null
                && order.getId() != null
                && shipmentItemRepository.existsByOrderIdAndDistributorEmail(order.getId(), actorEmail);
        boolean orderAssignedToActor = order.getDistributorEmail() == null
                || actorEmail.equalsIgnoreCase(order.getDistributorEmail());
        if (!isAdmin && !orderAssignedToActor && !hasVisibleItem) {
            throw new AccessDeniedException("Đơn hàng này chưa được gán cho bạn");
        }
        List<ShipmentItem> allAllocations = shipmentItemRepository == null || order.getId() == null
                ? List.of()
                : shipmentItemRepository.findWithShipmentAndOrderItemByOrderId(order.getId());
        Map<Long, List<ShipmentItem>> visibleByOrderItem = new HashMap<>();
        for (ShipmentItem si : allAllocations) {
            if (!isAdmin) {
                String owner = si.getShipment() == null ? null : si.getShipment().getDistributorEmail();
                if (owner == null || !actorEmail.equalsIgnoreCase(owner)) continue;
            }
            if (si.getOrderItem() != null) {
                visibleByOrderItem.computeIfAbsent(si.getOrderItem().getId(), ignored -> new ArrayList<>()).add(si);
            }
        }
        List<OrderFulfillmentResponse.OrderItemFulfillment> itemSummaries = order.getItems().stream().map(oi -> {
            List<ShipmentItem> sis = visibleByOrderItem.getOrDefault(oi.getId(), List.of());
            BigDecimal orderedQty = Optional.ofNullable(parseOrderedQuantity(oi.getQty())).orElse(BigDecimal.ZERO);
            BigDecimal allocated = BigDecimal.ZERO;
            BigDecimal inTransit = BigDecimal.ZERO;
            BigDecimal delivered = BigDecimal.ZERO;
            BigDecimal damaged = BigDecimal.ZERO;
            List<OrderFulfillmentResponse.ShipmentAllocationSummary> shipments = new ArrayList<>();
            for (ShipmentItem si : sis) {
                if (si.getItemStatus() != ShipmentItemStatus.CANCELLED) {
                    allocated = allocated.add(si.getPlannedQuantity());
                }
                if (si.getItemStatus() == ShipmentItemStatus.IN_TRANSIT) {
                    inTransit = inTransit.add(si.getPlannedQuantity());
                }
                delivered = delivered.add(si.getReceivedQuantity());
                damaged = damaged.add(si.getDamagedQuantity());
                Shipment s = si.getShipment();
                shipments.add(new OrderFulfillmentResponse.ShipmentAllocationSummary(
                        si.getId(),
                        s == null ? null : s.getShipmentCode(),
                        s == null ? null : s.getStatus(),
                        si.getItemStatus().name(),
                        si.getLotCode(),
                        si.getQrCode(),
                        si.getPlannedQuantity(),
                        si.getReceivedQuantity(),
                        si.getDamagedQuantity(),
                        si.getUnit(),
                        s == null ? null : s.getActualArrival()
                ));
            }
            BigDecimal remaining = orderedQty.subtract(allocated).max(BigDecimal.ZERO);
            String fulfillmentStatus = oi.getFulfillmentStatus() != null
                    ? oi.getFulfillmentStatus().name()
                    : OrderItemFulfillmentStatus.PENDING_WAREHOUSE.name();
            return new OrderFulfillmentResponse.OrderItemFulfillment(
                    oi.getId(),
                    oi.getProductId(),
                    oi.getName(),
                    orderedQty,
                    allocated,
                    inTransit,
                    delivered,
                    damaged,
                    remaining,
                    fulfillmentStatus,
                    shipments
            );
        }).toList();
        return new OrderFulfillmentResponse(order.getOrderCode(), order.getStatus(), itemSummaries);
    }

    @Transactional(readOnly = true)
    public List<TrackingEventResponse> tracking(String shipmentCode, String actorEmail, boolean isAdmin) {
        Shipment shipment = findVisibleShipment(shipmentCode, actorEmail, isAdmin);
        return trackingEventRepository.findByShipmentIdOrderByEventTimeDesc(shipment.getId()).stream()
                .map(this::toTrackingEventResponse)
                .toList();
    }

    @Transactional
    public ShipmentResponse create(CreateShipmentRequest request, String actorEmail, boolean isAdmin) {
        String shipmentCode = optionalText(request.shipmentCode());
        if (shipmentCode == null) shipmentCode = generatedShipmentCode();
        shipmentCode = shipmentCode.toUpperCase(Locale.ROOT);
        if (shipmentRepository.findByShipmentCodeIgnoreCase(shipmentCode).isPresent()) {
            throw new ConflictException("Mã chuyến vận chuyển đã tồn tại");
        }
        String assigneeEmail = optionalText(request.distributorEmail());
        if (!isAdmin && assigneeEmail != null && !actorEmail.equalsIgnoreCase(assigneeEmail)) {
            throw new AccessDeniedException("Distributor chỉ có thể tạo chuyến cho chính mình");
        }
        if (assigneeEmail == null) assigneeEmail = actorEmail;
        assigneeEmail = assigneeEmail.toLowerCase(Locale.ROOT);
        List<CreateShipmentItemRequest> itemRequests = request.items() == null ? List.of() : request.items();
        List<PreparedShipmentItem> preparedItems = prepareShipmentItems(itemRequests);
        List<String> orderCodes = !preparedItems.isEmpty()
                ? mergeOrderCodes(splitCodes(joinCodes(request.orderCodes())), preparedItems)
                : splitCodes(joinCodes(request.orderCodes()));
        String lotCode = optionalText(request.lotCode());
        if (lotCode == null && !preparedItems.isEmpty()) {
            lotCode = preparedItems.getFirst().lotCode();
        }
        Warehouse originWarehouse = request.originWarehouseId() == null ? null
                : warehouses.findById(request.originWarehouseId()).filter(Warehouse::isActive)
                        .orElseThrow(() -> new ConflictException("Kho xuất không tồn tại hoặc đã ngừng hoạt động."));
        String origin = originWarehouse != null ? originWarehouse.getName() : optionalText(request.origin());
        if (origin == null) throw new IllegalArgumentException("Điểm xuất phát không được để trống.");
        Warehouse destinationWarehouse = request.destinationWarehouseId() == null ? null
                : warehouses.findById(request.destinationWarehouseId()).filter(Warehouse::isActive)
                        .orElseThrow(() -> new ConflictException("Kho đích không tồn tại hoặc đã ngừng hoạt động."));
        String destination = destinationWarehouse == null ? optionalText(request.destination()) : destinationWarehouse.getName();
        if (destination == null) throw new IllegalArgumentException("Điểm đến không được để trống.");
        if (destinationWarehouse != null && !orderCodes.isEmpty())
            throw new ConflictException("Chuyến giao đơn khách dùng địa chỉ nhận của khách.");
        if (originWarehouse != null && destinationWarehouse != null
                && originWarehouse.getId().equals(destinationWarehouse.getId()))
            throw new IllegalArgumentException("Kho xuất phát và kho đích không được trùng nhau.");
        if (originWarehouse != null && request.plannedQuantityKg() != null)
            throw new ConflictException("Chuyến chuyển kho giữa 2 kho không dùng khối lượng thu gom nông trại.");
        if (request.plannedQuantityKg() != null) {
            if (destinationWarehouse == null || lotCode == null)
                throw new ConflictException("Chuyến nhập theo khối lượng phải chọn kho đích và lô thu hoạch.");
            lotCode = validateInboundPlan(lotCode, request.plannedQuantityKg());
        }
        List<com.example.myfullstackapp.entity.Order> claimedOrders = claimOrders(orderCodes, assigneeEmail, shipmentCode, !preparedItems.isEmpty());
        Instant dispatchTime = parseInstant(request.dispatchTime());
        validateDispatchTime(dispatchTime, lotCode, originWarehouse);

        Shipment shipment = Shipment.builder()
                .shipmentCode(shipmentCode)
                .distributorEmail(assigneeEmail)
                .orderCodes(joinCodes(orderCodes))
                .driverName(request.driverName().trim())
                .driverPhone(optionalText(request.driverPhone()))
                .vehicleNumber(request.vehicleNumber().trim())
                .origin(origin)
                .destination(destination)
                .originWarehouseId(request.originWarehouseId())
                .destinationWarehouseId(request.destinationWarehouseId())
                .plannedQuantityKg(request.plannedQuantityKg())
                .receivedQuantityKg(request.plannedQuantityKg() == null ? null : BigDecimal.ZERO)
                .productSummary(request.productSummary().trim())
                .lotCode(lotCode)
                .temperatureC(request.temperatureC())
                .status("PREPARING")
                .dispatchTime(dispatchTime)
                .estimatedArrival(parseInstant(request.estimatedArrival()))
                .build();
        Shipment saved = shipmentRepository.save(shipment);
        persistPreparedShipmentItems(saved, preparedItems);
        for (com.example.myfullstackapp.entity.Order order : claimedOrders) {
            if (saved.getDriverName() != null && !saved.getDriverName().isBlank()) {
                order.setDriverName(saved.getDriverName());
            }
            if (saved.getDriverPhone() != null && !saved.getDriverPhone().isBlank()) {
                order.setDriverPhone(saved.getDriverPhone());
            }
        }
        orderRepository.saveAll(claimedOrders);
        autoLinkWarehouseOutboundDocuments(saved, claimedOrders, preparedItems, actorEmail);
        recordEvent(saved, saved.getOrigin(), saved.getTemperatureC(), null, null, null, null,
                "PREPARING", "Đã tạo phiếu vận chuyển, chờ xuất phát.", Instant.now());
        notificationService.notifyDistributor(assigneeEmail, DistributorNotificationType.SHIPMENT_ASSIGNED,
                "Có chuyến hàng mới", "Bạn được phân công xử lý chuyến " + saved.getShipmentCode() + ".", saved.getShipmentCode());
        publishLotSync(saved, "PREPARING", saved.getOrigin(), saved.getTemperatureC(), null,
                "Đã tạo phiếu vận chuyển, chờ xuất phát.", actorEmail);
        publishChange(saved);
        return toResponse(saved);
    }

    private String validateInboundPlan(String lotCode, BigDecimal plannedKg) {
        var harvest = harvestLotRepository.findByCodeIgnoreCase(lotCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lô thu hoạch."));
        var lot = warehouseLots.lockForReceipt(harvest.getId().toString());
        if (!"APPROVED".equals(lot.status()) || lot.expiryDate().isBefore(InventoryService.today()))
            throw new ConflictException("Lô phải được duyệt xuất kho và còn hạn sử dụng.");
        var remaining = WarehouseLotQuery.initialKg(lot).subtract(movements.totalReceived(lot.id()))
                .subtract(shipmentRepository.outstandingPlannedKg(lot.lotCode()));
        if (plannedKg.compareTo(remaining) > 0)
            throw new ConflictException("Khối lượng chuyến vượt phần lô chưa được phân chuyến hoặc tiếp nhận.");
        return lot.lotCode();
    }

    @Transactional
    public ShipmentResponse update(String shipmentCode, UpdateShipmentRequest request, String actorEmail, boolean isAdmin) {
        Shipment shipment = lockVisibleShipment(shipmentCode, actorEmail, isAdmin);
        if (request.orderCodes() != null && !splitCodes(shipment.getOrderCodes()).equals(splitCodes(joinCodes(request.orderCodes())))) {
            throw new IllegalArgumentException("Không thể đổi đơn hàng của shipment đã tạo");
        }
        if (optionalText(request.driverName()) != null) shipment.setDriverName(request.driverName().trim());
        if (request.driverPhone() != null) shipment.setDriverPhone(optionalText(request.driverPhone()));
        if (optionalText(request.vehicleNumber()) != null) shipment.setVehicleNumber(request.vehicleNumber().trim());
        if (optionalText(request.origin()) != null) shipment.setOrigin(request.origin().trim());
        boolean linkedToWarehouse = shipment.getDestinationWarehouseId() != null || isLinkedWarehouseReceipt(shipment);
        if (linkedToWarehouse && ((optionalText(request.destination()) != null
                && !request.destination().trim().equalsIgnoreCase(shipment.getDestination()))
                || (request.lotCode() != null && !Objects.equals(optionalText(request.lotCode()), shipment.getLotCode()))))
            throw new ConflictException("Kho đích và lô trên chuyến đã được chốt theo chứng từ kho.");
        if (optionalText(request.destination()) != null) shipment.setDestination(request.destination().trim());
        if (optionalText(request.productSummary()) != null) shipment.setProductSummary(request.productSummary().trim());
        if (request.lotCode() != null) shipment.setLotCode(optionalText(request.lotCode()));
        if (request.temperatureC() != null) shipment.setTemperatureC(request.temperatureC());
        if (request.dispatchTime() != null) {
            Instant dispatchTime = parseInstant(request.dispatchTime());
            Warehouse originWh = shipment.getOriginWarehouseId() != null
                    ? warehouses.findById(shipment.getOriginWarehouseId()).orElse(null)
                    : null;
            validateDispatchTime(dispatchTime, shipment.getLotCode(), originWh);
            shipment.setDispatchTime(dispatchTime);
        }
        if (request.estimatedArrival() != null) shipment.setEstimatedArrival(parseInstant(request.estimatedArrival()));
        lockedOrders(shipment).forEach(order -> {
            if (shipment.getDriverName() != null && !shipment.getDriverName().isBlank()) {
                order.setDriverName(shipment.getDriverName());
            }
            if (shipment.getDriverPhone() != null && !shipment.getDriverPhone().isBlank()) {
                order.setDriverPhone(shipment.getDriverPhone());
            }
            orderRepository.save(order);
        });
        if (isAdmin) notifyDistributorShipmentUpdated(shipment, "Thông tin chuyến hàng đã được quản trị viên cập nhật.");
        publishChange(shipment);
        return toResponse(shipment);
    }

    @Transactional
    public ShipmentResponse updateStatus(String shipmentCode, UpdateShipmentStatusRequest request, String actorEmail, boolean isAdmin) {
        Shipment shipment = lockVisibleShipment(shipmentCode, actorEmail, isAdmin);
        String status = normalizeStatus(request.status());
        if ("RECEIVED".equals(status)) throw new IllegalArgumentException("Chỉ có thể xác nhận đã tiếp nhận bằng quét QR bàn giao");
        String proofPhotoUrl = sanitizeProofPhotoUrl(request.proofPhotoUrl());
        validateStatusChange(shipment, status);
        if ("IN_TRANSIT".equals(status)) {
            autoLinkWarehouseOutboundDocuments(shipment, lockedOrders(shipment), List.of(), actorEmail);
            validateShipmentItemsReadyToStart(shipment);
        }
        Instant now = Instant.now();
        // fix(PR-76 Bug1): synchronize item statuses BEFORE deriving order statuses so that
        // deriveOrderStatusFromItems reads the updated item states (e.g. DELIVERED, not IN_TRANSIT).
        // Items are updated on a copy of the status first; shipment.setStatus is called after
        // synchronizeOrderStatuses so that any validation failure there leaves shipment unchanged.
        synchronizeShipmentItemStatuses(shipment, status, null, now);
        if ("CANCELLED".equals(status)) {
            releaseLinksOnCancellation(shipment);
        } else {
            synchronizeOrderStatuses(shipment, status, proofPhotoUrl);
        }
        shipment.setStatus(status);
        if ("IN_TRANSIT".equals(status) && shipment.getDispatchTime() == null) shipment.setDispatchTime(now);
        if (request.temperatureC() != null) shipment.setTemperatureC(request.temperatureC());
        Instant actualArrival = parseInstant(request.actualArrival());
        if (actualArrival != null) shipment.setActualArrival(actualArrival);
        if (("DELIVERED".equals(status) || "RECEIVED".equals(status)) && shipment.getActualArrival() == null) shipment.setActualArrival(now);
        recordEvent(shipment, Optional.ofNullable(optionalText(request.location())).orElse(shipment.getDestination()), request.temperatureC(), request.humidityPercent(),
                request.latitude(), request.longitude(), request.accuracyMeters(), status, optionalText(request.note()), proofPhotoUrl, now);
        notifyStatusChange(shipment, status, isAdmin);
        publishLotSync(shipment, status, Optional.ofNullable(optionalText(request.location())).orElse(shipment.getDestination()),
                request.temperatureC(), request.humidityPercent(), optionalText(request.note()), actorEmail);
        publishChange(shipment);
        return toResponse(shipment);
    }

    @Transactional
    public ShipmentResponse addTrackingEvent(String shipmentCode, CreateTrackingEventRequest request, String actorEmail, boolean isAdmin) {
        Shipment shipment = lockVisibleShipment(shipmentCode, actorEmail, isAdmin);
        if (isSampleGps(request.note()))
            throw new IllegalArgumentException("Tọa độ giả lập không được ghi vào hành trình thật.");
        String suppliedStatus = optionalText(request.status());
        String eventStatus = suppliedStatus == null ? shipment.getStatus() : normalizeTrackingOrShipmentStatus(suppliedStatus);
        String proofPhotoUrl = sanitizeProofPhotoUrl(request.proofPhotoUrl());
        Instant now = Instant.now();
        boolean lifecycleChanged = false;
        if (suppliedStatus != null && VALID_STATUSES.contains(eventStatus)) {
            if ("RECEIVED".equals(eventStatus)) throw new IllegalArgumentException("Chỉ có thể xác nhận đã tiếp nhận bằng quét QR bàn giao");
            if (!Objects.equals(shipment.getStatus(), eventStatus)) {
                validateStatusChange(shipment, eventStatus);
                if ("IN_TRANSIT".equals(eventStatus)) {
                    autoLinkWarehouseOutboundDocuments(shipment, lockedOrders(shipment), List.of(), actorEmail);
                    validateShipmentItemsReadyToStart(shipment);
                }
                // fix(PR-76 Bug1): sync item statuses before deriving order statuses
                synchronizeShipmentItemStatuses(shipment, eventStatus, null, now);
                if ("CANCELLED".equals(eventStatus)) {
                    releaseLinksOnCancellation(shipment);
                } else {
                    synchronizeOrderStatuses(shipment, eventStatus, proofPhotoUrl);
                }
                shipment.setStatus(eventStatus);                lifecycleChanged = true;
                if ("IN_TRANSIT".equals(eventStatus) && shipment.getDispatchTime() == null) shipment.setDispatchTime(now);
            } else if ("DELIVERED".equals(eventStatus) && proofPhotoUrl != null) {
                synchronizeOrderStatuses(shipment, eventStatus, proofPhotoUrl);
            }
        }
        Optional<ShipmentTrackingEvent> duplicateGpsEvent = lifecycleChanged
                ? Optional.empty()
                : findDuplicateGpsEvent(shipment, request, eventStatus, now);
        if (duplicateGpsEvent.isPresent()) {
            ShipmentTrackingEvent previousEvent = duplicateGpsEvent.get();
            // Keep a single meaningful journey marker while still refreshing the live GPS timestamp.
            previousEvent.setLocation(request.location().trim());
            previousEvent.setAccuracyMeters(request.accuracyMeters());
            previousEvent.setEventTime(now);
            trackingEventRepository.save(previousEvent);
            publishChange(shipment);
            return toResponse(shipment);
        }
        if (request.temperatureC() != null) shipment.setTemperatureC(request.temperatureC());
        if (("DELIVERED".equals(eventStatus) || "RECEIVED".equals(eventStatus)) && shipment.getActualArrival() == null) shipment.setActualArrival(now);
        recordEvent(shipment, request.location().trim(), request.temperatureC(), request.humidityPercent(),
                request.latitude(), request.longitude(), request.accuracyMeters(), eventStatus, optionalText(request.note()), proofPhotoUrl, now);
        createTemperatureAlerts(shipment, request.temperatureC(), optionalText(request.note()));
        if ("INCIDENT".equals(eventStatus) && !isAdmin) {
            notificationService.notifyAdmins(DistributorNotificationType.INCIDENT_REPORTED,
                    "Distributor báo sự cố", "Chuyến " + shipment.getShipmentCode() + ": " + Optional.ofNullable(optionalText(request.note())).orElse("Cần kiểm tra ngay."), shipment.getShipmentCode());
        } else if (lifecycleChanged) {
            notifyStatusChange(shipment, eventStatus, isAdmin);
        }
        publishLotSync(shipment, eventStatus, request.location().trim(), request.temperatureC(),
                request.humidityPercent(), optionalText(request.note()), actorEmail);
        publishChange(shipment);
        return toResponse(shipment);
    }

    private Optional<ShipmentTrackingEvent> findDuplicateGpsEvent(Shipment shipment, CreateTrackingEventRequest request,
                                                                    String eventStatus, Instant now) {
        if (request.latitude() == null || request.longitude() == null || shipment.getId() == null) return Optional.empty();
        return trackingEventRepository
                .findFirstByShipmentIdAndLatitudeIsNotNullAndLongitudeIsNotNullOrderByEventTimeDesc(shipment.getId())
                .filter(previousEvent -> isSameGpsHeartbeat(previousEvent, request, eventStatus, now));
    }

    private boolean isSameGpsHeartbeat(ShipmentTrackingEvent previousEvent, CreateTrackingEventRequest request,
                                       String eventStatus, Instant now) {
        if (previousEvent.getEventTime() == null
                || Duration.between(previousEvent.getEventTime(), now).abs().compareTo(GPS_DUPLICATE_WINDOW) > 0
                || !Objects.equals(previousEvent.getStatus(), eventStatus)
                || !Objects.equals(previousEvent.getTemperatureC(), request.temperatureC())
                || !Objects.equals(previousEvent.getHumidityPercent(), request.humidityPercent())
                || !Objects.equals(previousEvent.getNote(), optionalText(request.note()))) {
            return false;
        }
        return distanceInMeters(previousEvent.getLatitude(), previousEvent.getLongitude(), request.latitude(), request.longitude())
                < GPS_DUPLICATE_DISTANCE_METERS;
    }

    private double distanceInMeters(double firstLatitude, double firstLongitude, double secondLatitude, double secondLongitude) {
        double latitudeDelta = Math.toRadians(secondLatitude - firstLatitude);
        double longitudeDelta = Math.toRadians(secondLongitude - firstLongitude);
        double a = Math.sin(latitudeDelta / 2) * Math.sin(latitudeDelta / 2)
                + Math.cos(Math.toRadians(firstLatitude)) * Math.cos(Math.toRadians(secondLatitude))
                * Math.sin(longitudeDelta / 2) * Math.sin(longitudeDelta / 2);
        return 2 * 6_371_000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    @Transactional
    public ShipmentResponse receive(String shipmentCode, ReceiveShipmentRequest request, String actorEmail, boolean isAdmin) {
        Shipment shipment = lockVisibleShipment(shipmentCode, actorEmail, isAdmin);
        if (shipment.getDestinationWarehouseId() != null || isLinkedWarehouseReceipt(shipment) || (splitCodes(shipment.getOrderCodes()).isEmpty()
                && optionalText(shipment.getLotCode()) != null && !linked(shipment, WarehouseDocument.Type.OUTBOUND)))
            throw new ConflictException("Chuyến chở hàng về kho phải được kho đích xác nhận bằng phiếu nhập.");
        if ("PREPARING".equals(shipment.getStatus())) {
            throw new ConflictException("Chuyến chưa xuất phát. Hãy cập nhật sang IN_TRANSIT rồi DELIVERED trước khi lập biên nhận.");
        }
        if ("IN_TRANSIT".equals(shipment.getStatus())) {
            throw new ConflictException("Chuyến đang vận chuyển. Hãy xác nhận đã giao (DELIVERED) trước khi lập biên nhận.");
        }
        assertStatusTransition(shipment.getStatus(), "RECEIVED");
        // fix(PR-76 Bug3): validate receive items before processing
        if (request.items() != null && !request.items().isEmpty() && shipmentItemRepository != null) {
            Set<Long> shipmentItemIds = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipment.getId())
                    .stream().map(ShipmentItem::getId).collect(Collectors.toSet());
            for (ReceiveShipmentRequest.ReceiveShipmentItemInput input : request.items()) {
                if (input.shipmentItemId() == null || !shipmentItemIds.contains(input.shipmentItemId())) {
                    throw new ConflictException("ShipmentItem #" + input.shipmentItemId() + " không thuộc chuyến này.");
                }
                BigDecimal received = input.receivedQuantity() == null ? BigDecimal.ZERO : input.receivedQuantity();
                BigDecimal damaged = input.damagedQuantity() == null ? BigDecimal.ZERO : input.damagedQuantity();
                if (received.signum() < 0 || damaged.signum() < 0) {
                    throw new IllegalArgumentException("Số lượng nhận/hư không được âm cho ShipmentItem #" + input.shipmentItemId());
                }
                shipmentItemRepository.findById(input.shipmentItemId()).ifPresent(item -> {
                    if (received.add(damaged).compareTo(item.getPlannedQuantity()) > 0) {
                        throw new ConflictException("Tổng số nhận + hư (" + received.add(damaged).toPlainString()
                                + ") vượt số kế hoạch (" + item.getPlannedQuantity().toPlainString()
                                + ") của ShipmentItem #" + item.getId());
                    }
                });
            }
        }
        String proofPhotoUrl = sanitizeProofPhotoUrl(request.proofPhotoUrl());
        Instant receivedAt = parseInstant(request.receivedAt());
        if (receivedAt == null) receivedAt = Instant.now();
        // Items synced first so deriveOrderStatusFromItems sees final states
        synchronizeShipmentItemStatuses(shipment, "RECEIVED", request, receivedAt);
        synchronizeOrderStatuses(shipment, "RECEIVED", proofPhotoUrl);
        ShipmentReceipt receipt = shipmentReceiptRepository.findByShipmentId(shipment.getId())
                .orElseGet(() -> ShipmentReceipt.builder().shipment(shipment).build());
        receipt.setReceiverName(request.receiverName().trim());
        receipt.setReceiverPhone(optionalText(request.receiverPhone()));
        receipt.setNote(optionalText(request.note()));
        receipt.setQrValue(optionalText(request.qrValue()));
        if (proofPhotoUrl != null) receipt.setProofPhotoUrl(proofPhotoUrl);
        receipt.setReceivedAt(receivedAt);
        shipmentReceiptRepository.save(receipt);

        shipment.setStatus("RECEIVED");
        if (shipment.getActualArrival() == null) shipment.setActualArrival(receivedAt);
        recordEvent(shipment, shipment.getDestination(), shipment.getTemperatureC(), null, null, null, null, "RECEIVED",
                "Tiếp nhận QR bởi " + receipt.getReceiverName() + (receipt.getNote() == null ? "" : ": " + receipt.getNote()),
                Optional.ofNullable(proofPhotoUrl).orElse(receipt.getProofPhotoUrl()), receivedAt);
        if (!isAdmin) {
            notificationService.notifyAdmins(DistributorNotificationType.QR_RECEIVED,
                    "Chuyến hàng đã được tiếp nhận", "Chuyến " + shipment.getShipmentCode() + " đã có biên nhận QR.", shipment.getShipmentCode());
        }
        publishLotSync(shipment, "RECEIVED", shipment.getDestination(), shipment.getTemperatureC(), null,
                "Tiếp nhận QR bởi " + receipt.getReceiverName() + (receipt.getNote() == null ? "" : ": " + receipt.getNote()),
                receipt.getReceiverName());
        publishChange(shipment);
        return toResponse(shipment);
    }

    @Transactional
    public ShipmentResponse receiveItems(String shipmentCode, ReceiveShipmentItemsRequest request, String actorEmail, boolean isAdmin) {
        Shipment shipment = lockVisibleShipment(shipmentCode, actorEmail, isAdmin);
        if (shipment.getDestinationWarehouseId() != null || isLinkedWarehouseReceipt(shipment)) {
            throw new ConflictException("Chuyến chở hàng về kho phải được kho đích xác nhận bằng phiếu nhập.");
        }
        if (shipmentItemRepository == null) {
            throw new ConflictException("Dịch vụ tiếp nhận theo dòng hàng chưa sẵn sàng.");
        }
        List<ShipmentItem> shipmentItems = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipment.getId());
        if (shipmentItems.isEmpty()) {
            throw new ConflictException("Chuyến hàng này chưa có danh sách ShipmentItem để kiểm đếm theo dòng.");
        }
        boolean alreadyReceived = "RECEIVED".equals(shipment.getStatus());
        if (!alreadyReceived && !"IN_TRANSIT".equals(shipment.getStatus()) && !"DELIVERED".equals(shipment.getStatus())) {
            throw new ConflictException("Chuyến hàng ở trạng thái " + shipment.getStatus() + " chưa thể tiếp nhận.");
        }

        Map<Long, ShipmentItem> itemsById = new LinkedHashMap<>();
        for (ShipmentItem si : shipmentItems) {
            itemsById.put(si.getId(), si);
        }
        Map<Long, ReceiveShipmentItemsRequest.ReceiveItemLine> payloadByItemId = new LinkedHashMap<>();
        for (ReceiveShipmentItemsRequest.ReceiveItemLine line : request.items()) {
            if (!itemsById.containsKey(line.shipmentItemId())) {
                throw new IllegalArgumentException("ShipmentItem #" + line.shipmentItemId() + " không thuộc chuyến " + shipment.getShipmentCode());
            }
            if (payloadByItemId.putIfAbsent(line.shipmentItemId(), line) != null) {
                throw new IllegalArgumentException("Trùng ShipmentItem #" + line.shipmentItemId() + " trong cùng yêu cầu.");
            }
        }
        for (ShipmentItem si : shipmentItems) {
            if (si.getItemStatus() != ShipmentItemStatus.CANCELLED && !payloadByItemId.containsKey(si.getId())) {
                throw new ConflictException("Phải kiểm đếm đầy đủ tất cả dòng hàng (thiếu ShipmentItem #" + si.getId() + ").");
            }
        }

        String headerProofPhoto = sanitizeProofPhotoUrl(request.proofPhotoUrl());
        Instant receivedAt = parseInstant(request.receivedAt());
        if (receivedAt == null) receivedAt = Instant.now();

        if (alreadyReceived && isIdempotentReceiveItemsRetry(shipmentItems, payloadByItemId)) {
            return toResponse(shipment);
        }
        if (alreadyReceived) {
            throw new ConflictException("Chuyến hàng đã được tiếp nhận trước đó với kết quả khác.");
        }

        String firstQr = null;
        for (ReceiveShipmentItemsRequest.ReceiveItemLine line : request.items()) {
            ShipmentItem item = itemsById.get(line.shipmentItemId());
            String scannedQr = optionalText(line.scannedQrCode());
            if (scannedQr != null) {
                if (distributorQrService != null) {
                    distributorQrService.validateAndConsumeForShipmentItem(scannedQr, item, actorEmail, isAdmin);
                } else if (optionalText(item.getQrCode()) != null && !scannedQr.equalsIgnoreCase(item.getQrCode().trim())) {
                    throw new ConflictException("Mã QR quét không khớp ShipmentItem #" + item.getId());
                }
                if (firstQr == null) firstQr = scannedQr;
            } else if (optionalText(item.getQrCode()) != null) {
                throw new IllegalArgumentException("Vui lòng quét mã QR cho dòng hàng #" + item.getId());
            }

            BigDecimal received = line.receivedQuantity();
            BigDecimal damaged = line.damagedQuantity() == null ? BigDecimal.ZERO : line.damagedQuantity();
            if (received.add(damaged).compareTo(item.getPlannedQuantity()) > 0) {
                throw new IllegalArgumentException("Tổng số thực nhận + hư hỏng vượt quá số lượng kế hoạch của ShipmentItem #" + item.getId());
            }

            String explicitStatus = optionalText(line.itemStatus());
            if (explicitStatus != null
                    && !"DELIVERED".equalsIgnoreCase(explicitStatus)
                    && !"PARTIAL".equalsIgnoreCase(explicitStatus)
                    && !"DAMAGED".equalsIgnoreCase(explicitStatus)) {
                throw new IllegalArgumentException("Trạng thái dòng hàng không hợp lệ: " + explicitStatus);
            }
            ShipmentItemStatus nextStatus;
            if ("DAMAGED".equalsIgnoreCase(explicitStatus) || damaged.signum() > 0) {
                nextStatus = ShipmentItemStatus.DAMAGED;
            } else if ("PARTIAL".equalsIgnoreCase(explicitStatus) || received.compareTo(item.getPlannedQuantity()) < 0) {
                nextStatus = ShipmentItemStatus.PARTIAL;
            } else {
                nextStatus = ShipmentItemStatus.DELIVERED;
            }

            String issueNote = optionalText(line.issueNote());
            if ((nextStatus == ShipmentItemStatus.PARTIAL || nextStatus == ShipmentItemStatus.DAMAGED) && issueNote == null) {
                throw new IllegalArgumentException("Vui lòng nhập lý do cho dòng hàng giao thiếu/hư hỏng (#" + item.getId() + ").");
            }
            String lineProofPhoto = Optional.ofNullable(sanitizeProofPhotoUrl(line.proofPhotoUrl())).orElse(headerProofPhoto);
            if (nextStatus == ShipmentItemStatus.DAMAGED && lineProofPhoto == null) {
                throw new IllegalArgumentException("Dòng hàng hư hỏng (#" + item.getId() + ") bắt buộc phải có ảnh bằng chứng.");
            }

            item.setScannedQrCode(scannedQr);
            item.setReceivedQuantity(received);
            item.setDamagedQuantity(damaged);
            item.setItemStatus(nextStatus);
            item.setIssueNote(issueNote);
            if (lineProofPhoto != null) item.setProofPhotoUrl(lineProofPhoto);
            item.setReceivedAt(receivedAt);
            shipmentItemRepository.save(item);
            refreshOrderItemFulfillment(item.getOrderItem());
            if ((nextStatus == ShipmentItemStatus.PARTIAL || nextStatus == ShipmentItemStatus.DAMAGED)
                    && coldChainIncidentService != null) {
                coldChainIncidentService.createFromReceiveLine(item, lineProofPhoto, issueNote);
            }
            if (shipmentChatService != null) {
                shipmentChatService.createReceiptIncident(shipment, item);
            }
        }

        ShipmentReceipt receipt = shipmentReceiptRepository.findByShipmentId(shipment.getId())
                .orElseGet(() -> ShipmentReceipt.builder().shipment(shipment).build());
        receipt.setReceiverName(request.receiverName().trim());
        receipt.setReceiverPhone(optionalText(request.receiverPhone()));
        receipt.setNote(optionalText(request.note()));
        receipt.setQrValue(firstQr);
        if (headerProofPhoto != null) receipt.setProofPhotoUrl(headerProofPhoto);
        receipt.setReceivedAt(receivedAt);
        shipmentReceiptRepository.save(receipt);

        if ("IN_TRANSIT".equals(shipment.getStatus())) {
            validateStatusChange(shipment, "DELIVERED");
            shipment.setStatus("DELIVERED");
            if (shipment.getActualArrival() == null) shipment.setActualArrival(receivedAt);
            recordEvent(shipment, shipment.getDestination(), shipment.getTemperatureC(), null, null, null, null, "DELIVERED",
                    "Xác nhận giao đến điểm nhận trước khi kiểm đếm theo dòng hàng", null, receivedAt);
        }
        validateStatusChange(shipment, "RECEIVED");
        synchronizeOrderStatuses(shipment, "RECEIVED", headerProofPhoto);
        shipment.setStatus("RECEIVED");
        if (shipment.getActualArrival() == null) shipment.setActualArrival(receivedAt);
        recordEvent(shipment, shipment.getDestination(), shipment.getTemperatureC(), null, null, null, null, "RECEIVED",
                "Tiếp nhận theo dòng hàng bởi " + receipt.getReceiverName() + (receipt.getNote() == null ? "" : ": " + receipt.getNote()),
                Optional.ofNullable(headerProofPhoto).orElse(receipt.getProofPhotoUrl()), receivedAt);
        if (!isAdmin) {
            notificationService.notifyAdmins(DistributorNotificationType.QR_RECEIVED,
                    "Chuyến hàng đã được tiếp nhận", "Chuyến " + shipment.getShipmentCode() + " đã hoàn tất kiểm đếm theo dòng.", shipment.getShipmentCode());
        }
        publishLotSync(shipment, "RECEIVED", shipment.getDestination(), shipment.getTemperatureC(), null,
                "Tiếp nhận theo dòng hàng bởi " + receipt.getReceiverName(), receipt.getReceiverName());
        publishChange(shipment);
        return toResponse(shipment);
    }

    private boolean isIdempotentReceiveItemsRetry(
            List<ShipmentItem> currentItems,
            Map<Long, ReceiveShipmentItemsRequest.ReceiveItemLine> payloadByItemId
    ) {
        for (ShipmentItem item : currentItems) {
            if (item.getItemStatus() == ShipmentItemStatus.CANCELLED) continue;
            ReceiveShipmentItemsRequest.ReceiveItemLine line = payloadByItemId.get(item.getId());
            if (line == null || item.getReceivedAt() == null) return false;
            BigDecimal reqDamaged = line.damagedQuantity() == null ? BigDecimal.ZERO : line.damagedQuantity();
            if (item.getReceivedQuantity().compareTo(line.receivedQuantity()) != 0
                    || item.getDamagedQuantity().compareTo(reqDamaged) != 0
                    || !Objects.equals(optionalText(item.getScannedQrCode()), optionalText(line.scannedQrCode()))) {
                return false;
            }
        }
        return true;
    }

    @Transactional(readOnly = true)
    public List<DistributorNotificationResponse> notifications(String actorEmail, boolean unreadOnly) {
        return notificationService.list(actorEmail, unreadOnly);
    }

    @Transactional(readOnly = true)
    public long unreadNotificationCount(String actorEmail) {
        return notificationService.unreadCount(actorEmail);
    }

    @Transactional
    public DistributorNotificationResponse markNotificationRead(UUID notificationId, String actorEmail) {
        return notificationService.markRead(notificationId, actorEmail);
    }

    @Transactional
    public long markAllNotificationsRead(String actorEmail) {
        return notificationService.markAllRead(actorEmail);
    }

    @Transactional
    public void requestSupport(String shipmentCode, CreateShipmentSupportRequest request, String actorEmail, boolean isAdmin) {
        Shipment shipment = findVisibleShipment(shipmentCode, actorEmail, isAdmin);
        if (isAdmin) throw new AccessDeniedException("Chỉ Distributor mới có thể gửi yêu cầu hỗ trợ");
        notificationService.notifyAdmins(DistributorNotificationType.SUPPORT_REQUEST,
                "Distributor cần hỗ trợ", "Chuyến " + shipment.getShipmentCode() + ": " + request.message().trim(), shipment.getShipmentCode());
    }

    private List<Shipment> visibleShipments(String actorEmail, boolean isAdmin, String status) {
        String normalizedStatus = optionalText(status) == null ? null : normalizeStatus(status);
        if (isAdmin) {
            return normalizedStatus == null
                    ? shipmentRepository.findAllByOrderByCreatedAtDesc()
                    : shipmentRepository.findByStatusOrderByCreatedAtDesc(normalizedStatus);
        }
        return normalizedStatus == null
                ? shipmentRepository.findByDistributorEmailIgnoreCaseOrderByCreatedAtDesc(actorEmail)
                : shipmentRepository.findByDistributorEmailIgnoreCaseAndStatusOrderByCreatedAtDesc(actorEmail, normalizedStatus);
    }

    private Shipment findVisibleShipment(String shipmentCode, String actorEmail, boolean isAdmin) {
        Shipment shipment = shipmentRepository.findByShipmentCodeIgnoreCase(shipmentCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy chuyến vận chuyển"));
        return requireShipmentAccess(shipment, actorEmail, isAdmin);
    }

    private Shipment lockVisibleShipment(String code, String actorEmail, boolean isAdmin) {
        Shipment shipment = shipmentRepository.findByCodeForUpdate(code)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy chuyến vận chuyển"));
        return requireShipmentAccess(shipment, actorEmail, isAdmin);
    }

    private Shipment requireShipmentAccess(Shipment shipment, String actorEmail, boolean isAdmin) {
        if (!isAdmin && !actorEmail.equalsIgnoreCase(shipment.getDistributorEmail())) {
            throw new AccessDeniedException("Bạn không có quyền truy cập chuyến vận chuyển này");
        }
        return shipment;
    }

    private ShipmentTrackingEvent recordEvent(Shipment shipment, String location, Double temperatureC, Double humidityPercent,
                                               Double latitude, Double longitude, Double accuracyMeters, String status, String note, Instant eventTime) {
        return recordEvent(shipment, location, temperatureC, humidityPercent, latitude, longitude, accuracyMeters, status, note, null, eventTime);
    }

    private ShipmentTrackingEvent recordEvent(Shipment shipment, String location, Double temperatureC, Double humidityPercent,
                                               Double latitude, Double longitude, Double accuracyMeters, String status, String note,
                                               String proofPhotoUrl, Instant eventTime) {
        return trackingEventRepository.save(ShipmentTrackingEvent.builder()
                .shipment(shipment)
                .location(location)
                .temperatureC(temperatureC)
                .humidityPercent(humidityPercent)
                .latitude(latitude)
                .longitude(longitude)
                .accuracyMeters(accuracyMeters)
                .status(status)
                .note(note)
                .proofPhotoUrl(proofPhotoUrl)
                .eventTime(eventTime)
                .build());
    }

    private boolean isLinkedWarehouseReceipt(Shipment shipment) {
        return linked(shipment, WarehouseDocument.Type.INBOUND) || linked(shipment, WarehouseDocument.Type.TRANSFER);
    }

    private boolean linked(Shipment shipment, WarehouseDocument.Type type) {
        return warehouseDocuments.existsByHandoverShipmentIdAndTypeAndStatusNot(
                shipment.getId(), type, WarehouseDocument.Status.CANCELLED);
    }

    private List<Order> lockedOrders(Shipment shipment) {
        var codes = splitCodes(shipment.getOrderCodes());
        return codes.isEmpty() ? List.of() : orderRepository.findAllByOrderCodeInForUpdate(codes);
    }

    private void synchronizeOrderStatuses(Shipment shipment, String shipmentStatus) {
        synchronizeOrderStatuses(shipment, shipmentStatus, null);
    }

    private void synchronizeOrderStatuses(Shipment shipment, String shipmentStatus, String proofPhotoUrl) {
        if (!Set.of("IN_TRANSIT", "DELIVERED", "RECEIVED").contains(shipmentStatus)) return;
        var linked = lockedOrders(shipment);
        if (linked.size() != splitCodes(shipment.getOrderCodes()).size())
            throw new ConflictException("Có đơn trên chuyến không còn tồn tại.");
        boolean starting = "IN_TRANSIT".equals(shipmentStatus);
        String next = starting ? "SHIPPING" : "DELIVERED";
        boolean canStart = linked.isEmpty();
        for (Order order : linked) {
            String current = OrderStatusRules.normalize(order.getStatus());
            if (Set.of("CANCELLED", "CANCELED", "REFUNDED").contains(current))
                continue;
            if (Set.of("DELIVERED", "COMPLETED").contains(current)) {
                if (!starting && proofPhotoUrl != null && !warehouseOrders.hasUndeliveredWarehousePortions(order.getId(), shipment.getId())) {
                    order.setDeliveryProofPhotoUrl(proofPhotoUrl);
                }
                continue;
            }
            if (starting) {
                if (PayOSService.isPayos(order) && !PayOSService.isVerifiedPayos(order))
                    throw new ConflictException("Đơn " + order.getOrderCode() + " chưa xác nhận thanh toán PayOS.");
                if (!OrderStatusRules.canTransition(current, next)
                        && !Set.of("PENDING", "PROCESSING", "SHIPPING").contains(current))
                    throw new ConflictException("Đơn " + order.getOrderCode()
                            + " đang ở trạng thái " + current + ", không thể chuyển sang đang vận chuyển.");
                if (!warehouseOrders.hasCompleteHandover(order.getId(), shipment.getId()))
                    throw new ConflictException("Đơn " + order.getOrderCode() + " chưa đủ điều kiện bàn giao từ kho cho chuyến.");
                canStart = true;
                order.setStatus(next);
            } else {
                if (!OrderStatusRules.canTransition(current, next) && !"SHIPPING".equals(current) && !"PARTIAL".equals(current)) {
                    continue;
                }
                Optional<String> itemDerivedStatus = deriveOrderStatusFromItems(order);
                if (itemDerivedStatus.isPresent()) {
                    String target = itemDerivedStatus.get();
                    order.setStatus(target);
                    if ("DELIVERED".equals(target)) {
                        completeDeliveredOrder(order, shipment, proofPhotoUrl);
                    } else if (proofPhotoUrl != null && "PARTIAL".equals(target)) {
                        order.setDeliveryProofPhotoUrl(proofPhotoUrl);
                        if (codReconciliationService != null) {
                            codReconciliationService.ensureForCodDelivery(order, shipment);
                        }
                    }
                } else if (warehouseOrders.hasUndeliveredWarehousePortions(order.getId(), shipment.getId())) {
                    order.setStatus("SHIPPING");
                } else {
                    order.setStatus(next);
                    completeDeliveredOrder(order, shipment, proofPhotoUrl);
                }
            }
            if (optionalText(shipment.getDriverName()) != null) order.setDriverName(shipment.getDriverName());
            if (optionalText(shipment.getDriverPhone()) != null) order.setDriverPhone(shipment.getDriverPhone());
        }
        if (starting && !canStart)
            throw new ConflictException("Chuyến không còn đơn hàng có thể giao.");
    }

    private void completeDeliveredOrder(Order order, String proofPhotoUrl) {
        if (proofPhotoUrl != null) {
            order.setDeliveryProofPhotoUrl(proofPhotoUrl);
        }
        if (order.getPaidAt() == null) {
            order.setPaidAt(java.time.LocalDateTime.now());
        }
        if (order.getPaymentRef() == null && "COD".equalsIgnoreCase(order.getPaymentMethod())) {
            order.setPaymentRef("COD-PAID-" + order.getOrderCode());
        }
        if (loyaltyService != null) {
            int basePts = LoyaltyService.resolveOrderBasePoints(order);
            if (basePts > 0) {
                loyaltyService.awardOrderPoints(
                        order.getUserEmail(),
                        order.getTotal() != null ? order.getTotal() : 0L,
                        order.getOrderCode(),
                        basePts
                );
            }
        }
    }

    private void refreshOrderItemFulfillment(OrderItem orderItem) {
        if (orderItem == null || orderItemRepository == null || shipmentItemRepository == null) return;
        List<ShipmentItem> allocations = shipmentItemRepository.findByOrderItemIdOrderByCreatedAtAsc(orderItem.getId());
        if (allocations.isEmpty()) return;
        boolean anyInTransit = allocations.stream().anyMatch(si -> si.getItemStatus() == ShipmentItemStatus.IN_TRANSIT);
        boolean anyDamagedOrPartial = allocations.stream().anyMatch(si ->
                si.getItemStatus() == ShipmentItemStatus.DAMAGED || si.getItemStatus() == ShipmentItemStatus.PARTIAL);
        boolean allDelivered = allocations.stream().allMatch(si ->
                si.getItemStatus() == ShipmentItemStatus.DELIVERED || si.getItemStatus() == ShipmentItemStatus.CANCELLED);
        BigDecimal totalDelivered = allocations.stream()
                .filter(si -> si.getItemStatus() != ShipmentItemStatus.CANCELLED)
                .map(ShipmentItem::getReceivedQuantity)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal orderedQty = parseOrderedQuantity(orderItem.getQty());
        if (anyInTransit) {
            orderItem.setFulfillmentStatus(OrderItemFulfillmentStatus.SHIPPING);
        } else if (anyDamagedOrPartial) {
            orderItem.setFulfillmentStatus(OrderItemFulfillmentStatus.PARTIAL);
        } else if (allDelivered && (orderedQty == null || totalDelivered.compareTo(orderedQty) >= 0)) {
            orderItem.setFulfillmentStatus(OrderItemFulfillmentStatus.DELIVERED);
        } else if (allDelivered && totalDelivered.signum() > 0) {
            orderItem.setFulfillmentStatus(OrderItemFulfillmentStatus.PARTIAL);
        }
        orderItemRepository.save(orderItem);
    }

    private Optional<String> deriveOrderStatusFromItems(Order order) {
        if (shipmentItemRepository == null || order.getId() == null) return Optional.empty();
        List<ShipmentItem> allocations = shipmentItemRepository.findWithShipmentAndOrderItemByOrderId(order.getId());
        if (allocations.isEmpty()) return Optional.empty();
        List<OrderItem> items = order.getItems();
        if (items == null || items.isEmpty()) return Optional.empty();
        boolean anyShipping = allocations.stream().anyMatch(si ->
                si.getItemStatus() == ShipmentItemStatus.IN_TRANSIT
                        || si.getItemStatus() == ShipmentItemStatus.ASSIGNED
                        || si.getItemStatus() == ShipmentItemStatus.READY_FOR_PICKUP);
        boolean anyDamagedOrPartial = allocations.stream().anyMatch(si ->
                si.getItemStatus() == ShipmentItemStatus.DAMAGED || si.getItemStatus() == ShipmentItemStatus.PARTIAL)
                || items.stream().anyMatch(oi -> oi.getFulfillmentStatus() == OrderItemFulfillmentStatus.PARTIAL);
        boolean allDelivered = items.stream().allMatch(oi -> oi.getFulfillmentStatus() == OrderItemFulfillmentStatus.DELIVERED);
        boolean allCancelled = allocations.stream().allMatch(si -> si.getItemStatus() == ShipmentItemStatus.CANCELLED);
        if (anyShipping) return Optional.of("SHIPPING");
        if (anyDamagedOrPartial) return Optional.of("PARTIAL");
        if (allDelivered) return Optional.of("DELIVERED");
        if (allCancelled) return Optional.of("CANCELLED");
        return Optional.of("SHIPPING");
    }

    /**
     * Tracking health (on schedule/delayed/incident) is separate from a
     * shipment lifecycle. Legacy clients can still send lifecycle statuses
     * here, while the documented tracking statuses are now accepted too.
     */
    private String normalizeTrackingOrShipmentStatus(String status) {
        String normalized = status.trim().toUpperCase(Locale.ROOT);
        if (VALID_STATUSES.contains(normalized) || VALID_TRACKING_STATUSES.contains(normalized)) return normalized;
        throw new IllegalArgumentException("Trạng thái theo dõi không hợp lệ");
    }

    private long pendingDeliveryOrders(String actorEmail, boolean isAdmin) {
        long confirmed = isAdmin
                ? orderRepository.countByStatusIgnoreCase("CONFIRMED")
                : orderRepository.countByStatusIgnoreCaseAndDistributorEmailIsNull("CONFIRMED")
                + orderRepository.countByStatusIgnoreCaseAndDistributorEmailIgnoreCase("CONFIRMED", actorEmail);
        long paid = isAdmin
                ? orderRepository.countByStatusIgnoreCase("PAID")
                : orderRepository.countByStatusIgnoreCaseAndDistributorEmailIsNull("PAID")
                + orderRepository.countByStatusIgnoreCaseAndDistributorEmailIgnoreCase("PAID", actorEmail);
        return confirmed + paid;
    }

    /**
     * Lock order rows before associating them with a new shipment. This makes
     * the first successful Distributor claim authoritative and prevents two
     * concurrent distributors from creating shipments for the same order.
     */
    private List<com.example.myfullstackapp.entity.Order> claimOrders(List<String> orderCodes, String actorEmail, String shipmentCode) {
        return claimOrders(orderCodes, actorEmail, shipmentCode, false);
    }

    private List<com.example.myfullstackapp.entity.Order> claimOrders(List<String> orderCodes, String actorEmail, String shipmentCode, boolean itemScoped) {
        if (orderCodes.isEmpty()) return List.of();
        List<com.example.myfullstackapp.entity.Order> orders = orderRepository.findAllByOrderCodeInForUpdate(orderCodes);
        if (orders.size() != orderCodes.size()) throw new ResourceNotFoundException("Có đơn hàng không tồn tại");
        for (com.example.myfullstackapp.entity.Order order : orders) {
            String status = order.getStatus() == null ? "" : order.getStatus().trim().toUpperCase(Locale.ROOT);
            if (!Set.of("CONFIRMED", "PENDING", "PAID", "PROCESSING", "SHIPPING", "PARTIAL").contains(status)) {
                throw new IllegalArgumentException("Đơn hàng không còn đủ điều kiện tạo vận chuyển: " + order.getOrderCode());
            }
            // fix(PR-76 Bug2): ownership check applies in both itemScoped and legacy modes.
            // A distributor that only owns a warehouse reservation must not be able to
            // claim an order that already belongs to a different distributor.
            // Exception: itemScoped=true allows multiple distributors to share one order
            // (each distributor handles a different warehouse). The check still prevents
            // a distributor from replacing another's claim on a non-item-scoped shipment.
            if (!itemScoped) {
                if (order.getDistributorEmail() != null && !actorEmail.equalsIgnoreCase(order.getDistributorEmail())) {
                    throw new ConflictException("Đơn hàng đã được Distributor khác nhận: " + order.getOrderCode());
                }
                if (shipmentRepository.existsLegacyShipmentForOrderCode(order.getOrderCode())) {
                    int reservedWarehouses = order.getId() == null ? 0 : warehouseOrders.countReservedWarehouses(order.getId());
                    int activeShipments = shipmentRepository.countActiveShipmentsForOrderCode(order.getOrderCode());
                    if (reservedWarehouses <= 1 || activeShipments >= reservedWarehouses) {
                        throw new ConflictException("Đơn hàng đã thuộc một shipment: " + order.getOrderCode());
                    }
                }
            }
            if (order.getDistributorEmail() == null || order.getDistributorEmail().isBlank()) {
                order.setDistributorEmail(actorEmail);
            }
            if (order.getShipmentCode() == null || order.getShipmentCode().isBlank()) {
                order.setShipmentCode(shipmentCode);
            }
        }
        return orders;
    }

    private long expiringLots(List<Shipment> shipments, LocalDate today) {
        return shipments.stream()
                .map(Shipment::getLotCode)
                .map(this::optionalText)
                .filter(Objects::nonNull)
                .map(code -> harvestLotRepository.findByCodeIgnoreCase(code).orElse(null))
                .filter(Objects::nonNull)
                .map(HarvestLot::getExpiryDate)
                .map(this::parseDate)
                .filter(Objects::nonNull)
                .filter(expiryDate -> !expiryDate.isBefore(today) && !expiryDate.isAfter(today.plusDays(3)))
                .count();
    }

    private LocalDate parseDate(String value) {
        String text = optionalText(value);
        if (text == null) return null;
        for (DateTimeFormatter formatter : List.of(DateTimeFormatter.ISO_LOCAL_DATE, DateTimeFormatter.ofPattern("dd/MM/uuuu"))) {
            try {
                return LocalDate.parse(text, formatter);
            } catch (DateTimeParseException ignored) {
                // Try the next date representation retained by legacy harvest-lot data.
            }
        }
        return null;
    }

    private ShipmentResponse toResponse(Shipment shipment) {
        return toResponse(shipment, warehouseOrders.preparation(splitCodes(shipment.getOrderCodes())));
    }

    private ShipmentResponse toResponse(Shipment shipment, Map<String, OrderWarehousePreparation> preparation) {
        var orderCodes = splitCodes(shipment.getOrderCodes());
        Map<String, OrderWarehousePreparation> shipmentPreparation = new LinkedHashMap<>();
        for (String code : orderCodes) {
            if (preparation.containsKey(code)) shipmentPreparation.put(code, preparation.get(code));
        }
        List<TrackingEventResponse> trackingEvents = trackingEventRepository.findByShipmentIdOrderByEventTimeAsc(shipment.getId()).stream()
                .map(this::toTrackingEventResponse)
                .toList();
        ShipmentReceiptResponse receipt = shipmentReceiptRepository.findByShipmentId(shipment.getId())
                .map(item -> new ShipmentReceiptResponse(item.getReceiverName(), item.getReceiverPhone(), item.getNote(),
                        item.getQrValue(), item.getReceivedAt(), item.getProofPhotoUrl(),
                        outboundTracesForShipment(shipment.getId())))
                .orElse(null);
        return new ShipmentResponse(
                shipment.getId(), shipment.getShipmentCode(), orderCodes, shipment.getDriverName(), shipment.getDriverPhone(),
                shipment.getVehicleNumber(), shipment.getOrigin(), shipment.getDestination(), shipment.getProductSummary(), shipment.getLotCode(),
                shipment.getTemperatureC(), shipment.getStatus(), shipment.getDispatchTime(), shipment.getEstimatedArrival(), shipment.getActualArrival(),
                shipment.getCreatedAt(), trackingEvents, receipt, shipmentPreparation,
                shipment.getOriginWarehouseId(), shipment.getDestinationWarehouseId(), shipment.getPlannedQuantityKg(), shipment.getReceivedQuantityKg()
        );
    }

    private String normalizeStatus(String status) {
        String normalized = status.trim().toUpperCase(Locale.ROOT);
        if (!VALID_STATUSES.contains(normalized)) throw new IllegalArgumentException("Trạng thái chuyến hàng không hợp lệ");
        return normalized;
    }

    private void validateStatusChange(Shipment shipment, String nextStatus) {
        if ("CANCELLED".equals(nextStatus) && shipment.getReceivedQuantityKg() != null
                && shipment.getReceivedQuantityKg().signum() > 0)
            throw new ConflictException("Chuyến đã nhập một phần. Cần đối soát số lượng trước khi đóng chuyến.");
        assertStatusTransition(shipment.getStatus(), nextStatus);
    }

    private void assertStatusTransition(String currentStatus, String nextStatus) {
        if (Objects.equals(currentStatus, nextStatus)) {
            throw new IllegalArgumentException("Chuyến hàng đang ở trạng thái " + currentStatus + "; hãy ghi nhận hành trình nếu chỉ cập nhật vị trí hoặc cảm biến");
        }
        Map<String, Set<String>> allowedTransitions = Map.of(
                "PREPARING", Set.of("IN_TRANSIT", "CANCELLED"),
                "IN_TRANSIT", Set.of("DELIVERED", "CANCELLED"),
                "DELIVERED", Set.of("RECEIVED"),
                "RECEIVED", Set.of(),
                "CANCELLED", Set.of()
        );
        if (!allowedTransitions.getOrDefault(currentStatus, Set.of()).contains(nextStatus)) {
            throw new IllegalArgumentException("Không thể chuyển trạng thái từ " + currentStatus + " sang " + nextStatus);
        }
    }

    private void publishChange(Shipment shipment) {
        events.publishEvent(new DistributorShipmentChanged(shipment.getShipmentCode(), shipment.getDistributorEmail(), Instant.now()));
    }

    private void publishLotSync(Shipment shipment, String status, String location, Double temperatureC,
                                Double humidityPercent, String note, String actor) {
        if (shipment.getLotCode() == null || shipment.getLotCode().isBlank()) return;
        events.publishEvent(new DistributorLotSyncEvent(
                shipment.getLotCode().trim(),
                shipment.getShipmentCode(),
                status,
                shipment.getDriverName(),
                shipment.getVehicleNumber(),
                shipment.getOrigin(),
                shipment.getDestination(),
                location,
                temperatureC != null ? temperatureC : shipment.getTemperatureC(),
                humidityPercent,
                note,
                actor,
                !splitCodes(shipment.getOrderCodes()).isEmpty()
        ));
    }

    private void notifyDistributorShipmentUpdated(Shipment shipment, String message) {
        notificationService.notifyDistributor(shipment.getDistributorEmail(), DistributorNotificationType.SHIPMENT_UPDATED,
                "Thông tin chuyến hàng đã thay đổi", "Chuyến " + shipment.getShipmentCode() + ": " + message,
                shipment.getShipmentCode());
    }

    /** Sends the state change to the party that did not perform it. */
    private void notifyStatusChange(Shipment shipment, String status, boolean changedByAdmin) {
        if (changedByAdmin) {
            DistributorNotificationType type = "CANCELLED".equals(status)
                    ? DistributorNotificationType.SHIPMENT_CANCELLED
                    : DistributorNotificationType.STATUS_UPDATED;
            String title = "CANCELLED".equals(status) ? "Chuyến hàng đã bị hủy" : "Trạng thái chuyến hàng đã đổi";
            notificationService.notifyDistributor(shipment.getDistributorEmail(), type, title,
                    "Chuyến " + shipment.getShipmentCode() + " đã chuyển sang trạng thái " + status + ".",
                    shipment.getShipmentCode());
            return;
        }
        notificationService.notifyAdmins(DistributorNotificationType.STATUS_UPDATED,
                "Distributor đã cập nhật trạng thái",
                "Chuyến " + shipment.getShipmentCode() + " đã chuyển sang trạng thái " + status + ".",
                shipment.getShipmentCode());
    }

    private String generatedShipmentCode() {
        return "SHIP-" + DateTimeFormatter.ofPattern("yyMMddHHmmss").withZone(BUSINESS_ZONE).format(Instant.now())
                + "-" + UUID.randomUUID().toString().substring(0, 4).toUpperCase(Locale.ROOT);
    }

    private Instant parseInstant(String value) {
        String text = optionalText(value);
        if (text == null) return null;
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException ignored) {
            try {
                return OffsetDateTime.parse(text).toInstant();
            } catch (DateTimeParseException ignoredOffset) {
                try {
                    return LocalDateTime.parse(text).atZone(BUSINESS_ZONE).toInstant();
                } catch (DateTimeParseException exception) {
                    throw new IllegalArgumentException("Định dạng thời gian không hợp lệ");
                }
            }
        }
    }

    private void validateDispatchTime(Instant dispatchTime, String lotCode, Warehouse originWarehouse) {
        if (dispatchTime == null || lotCode == null || lotCode.isBlank()) {
            return;
        }
        String normalizedLotCode = lotCode.trim();
        harvestLotRepository.findByCodeIgnoreCase(normalizedLotCode).ifPresent(lot -> {
            LocalDate harvestDate = parseHarvestDate(lot.getHarvestDate());
            if (harvestDate != null) {
                Instant earliestHarvest = harvestDate.atStartOfDay(BUSINESS_ZONE).toInstant();
                if (dispatchTime.isBefore(earliestHarvest)) {
                    throw new ConflictException(
                            "Giờ xuất phát không thể trước ngày thu hoạch lô "
                                    + lot.getCode() + " (" + lot.getHarvestDate() + ")."
                    );
                }
            }
        });
        if (originWarehouse != null && stockBalanceRepository != null) {
            List<StockBalance> balances = stockBalanceRepository.findByLotCodeIgnoreCaseOrderByReceivedAtAsc(normalizedLotCode);
            if (balances != null) {
                balances.stream()
                        .filter(b -> originWarehouse.getId().equals(b.getWarehouseId()) && b.getReceivedAt() != null)
                        .map(StockBalance::getReceivedAt)
                        .min(Instant::compareTo)
                        .ifPresent(receivedAt -> {
                            if (dispatchTime.isBefore(receivedAt)) {
                                throw new ConflictException(
                                        "Giờ xuất phát không thể trước thời điểm nhập kho của lô "
                                                + normalizedLotCode + " tại " + originWarehouse.getName() + "."
                                );
                            }
                        });
            }
        }
    }

    private LocalDate parseHarvestDate(String rawDate) {
        String text = optionalText(rawDate);
        if (text == null) return null;
        for (DateTimeFormatter fmt : List.of(
                DateTimeFormatter.ofPattern("d/M/uuuu"),
                DateTimeFormatter.ISO_LOCAL_DATE
        )) {
            try {
                return LocalDate.parse(text, fmt);
            } catch (DateTimeParseException ignored) {
            }
        }
        return null;
    }

    private TrackingEventResponse toTrackingEventResponse(ShipmentTrackingEvent event) {
        return new TrackingEventResponse(
                event.getId(),
                event.getLocation(),
                event.getTemperatureC(),
                event.getHumidityPercent(),
                event.getLatitude(),
                event.getLongitude(),
                event.getAccuracyMeters(),
                event.getStatus(),
                event.getNote(),
                event.getEventTime(),
                event.getProofPhotoUrl()
        );
    }

    private String sanitizeProofPhotoUrl(String raw) {
        String cleaned = optionalText(raw);
        if (cleaned == null) return null;
        if (!ShipmentValidation.isValidProofPhotoUrlOrDataUri(cleaned)) {
            throw new IllegalArgumentException("Ảnh chứng minh giao hàng không hợp lệ hoặc vượt quá giới hạn dung lượng nén.");
        }
        return cleaned;
    }

    private String optionalText(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    static boolean isSampleGps(String note) {
        return note != null && note.toLowerCase(Locale.ROOT).contains("gps mẫu");
    }

    private String joinCodes(List<String> codes) {
        if (codes == null) return "";
        return codes.stream().map(this::optionalText).filter(Objects::nonNull).distinct().collect(Collectors.joining(","));
    }

    private List<String> splitCodes(String codes) {
        if (codes == null || codes.isBlank()) return List.of();
        return Arrays.stream(codes.split(",")).map(String::trim).filter(value -> !value.isBlank()).toList();
    }

    private record PreparedShipmentItem(
            OrderItem orderItem,
            Warehouse sourceWarehouse,
            WarehouseDocumentLine outboundLine,
            String lotCode,
            String qrCode,
            BigDecimal plannedQuantity,
            String unit
    ) { }

    private List<PreparedShipmentItem> prepareShipmentItems(List<CreateShipmentItemRequest> requests) {
        if (requests == null || requests.isEmpty()) return List.of();
        if (orderItemRepository == null || shipmentItemRepository == null) {
            throw new ConflictException("Dịch vụ phân bổ theo dòng hàng chưa sẵn sàng.");
        }
        List<PreparedShipmentItem> prepared = new ArrayList<>();
        Map<Long, BigDecimal> batchOrderItemTotals = new HashMap<>();
        Map<String, BigDecimal> batchOrderItemLotTotals = new HashMap<>();
        Set<UUID> usedOutboundLines = new HashSet<>();

        for (CreateShipmentItemRequest itemReq : requests) {
            if (itemReq.outboundDocumentLineId() == null && itemReq.reservationId() == null) {
                throw new ConflictException("Không thể tạo ShipmentItem chỉ bằng mã Lot nhập tay; phải chọn từ reservation hoặc dòng chứng từ xuất kho.");
            }
            OrderItem orderItem = orderItemRepository.findByIdForUpdate(itemReq.orderItemId())
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy dòng đơn hàng #" + itemReq.orderItemId()));
            Order order = orderItem.getOrder();
            if (order == null) {
                throw new ConflictException("Dòng đơn hàng không gắn với đơn hàng hợp lệ.");
            }
            Warehouse sourceWarehouse = warehouses.findById(itemReq.sourceWarehouseId())
                    .filter(Warehouse::isActive)
                    .orElseThrow(() -> new ConflictException("Kho nguồn không tồn tại hoặc đã ngừng hoạt động."));

            WarehouseDocumentLine outboundLine = null;
            String resolvedLotCode;
            if (itemReq.outboundDocumentLineId() != null) {
                if (warehouseDocumentLineRepository == null || stockReservationRepository == null) {
                    throw new ConflictException("Không thể kiểm tra dòng chứng từ xuất kho.");
                }
                if (!usedOutboundLines.add(itemReq.outboundDocumentLineId())) {
                    throw new ConflictException("Dòng chứng từ xuất kho bị trùng trong cùng chuyến.");
                }
                outboundLine = warehouseDocumentLineRepository.findByIdForUpdate(itemReq.outboundDocumentLineId())
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy dòng chứng từ xuất kho."));
                WarehouseDocument doc = outboundLine.getDocument();
                if (doc.getType() != WarehouseDocument.Type.OUTBOUND
                        || !Set.of(WarehouseDocument.Status.CONFIRMED, WarehouseDocument.Status.HANDED_OVER).contains(doc.getStatus())) {
                    throw new ConflictException("Chỉ có thể gán chuyến từ phiếu xuất kho đã xác nhận hoặc đã bàn giao.");
                }
                if (!sourceWarehouse.getId().equals(doc.getWarehouseId())) {
                    throw new ConflictException("Kho xuất trên chứng từ không khớp kho nguồn đã chọn.");
                }
                if (outboundLine.getShipmentItem() != null) {
                    throw new ConflictException("Dòng chứng từ xuất kho đã được gán cho chuyến khác.");
                }
                if (doc.getReservationId() == null) {
                    throw new ConflictException("Phiếu xuất kho chưa gắn reservation cho đơn hàng.");
                }
                StockReservation reservation = stockReservationRepository.findByIdAndWarehouseId(doc.getReservationId(), sourceWarehouse.getId())
                        .orElseThrow(() -> new ConflictException("Không tìm thấy reservation phù hợp tại kho nguồn."));
                if (!order.getId().equals(reservation.getOrderId())) {
                    throw new ConflictException("Reservation xuất kho không thuộc đơn hàng của OrderItem.");
                }
                var lot = warehouseLots.get(outboundLine.getLotId());
                validateEligibleLot(lot);
                if (!sameProduct(orderItem, lot.productId())) {
                    throw new ConflictException("Lô " + lot.lotCode() + " không thuộc sản phẩm của OrderItem.");
                }
                if (stockBalanceRepository != null) {
                    stockBalanceRepository.findByWarehouseIdAndLocationIdAndLotId(
                                    sourceWarehouse.getId(), outboundLine.getLocationId(), outboundLine.getLotId())
                            .ifPresent(balance -> {
                                if (balance.isHeld()) {
                                    throw new ConflictException("Lô " + lot.lotCode() + " đang bị giữ/quarantine.");
                                }
                            });
                }
                if (itemReq.plannedQuantity().compareTo(outboundLine.getQuantityKg()) > 0) {
                    throw new ConflictException("Số phân bổ vượt quá số lượng đã xuất kho trên dòng chứng từ.");
                }
                if (optionalText(itemReq.lotCode()) != null && !itemReq.lotCode().trim().equalsIgnoreCase(lot.lotCode())) {
                    throw new ConflictException("Mã lô không khớp với dòng chứng từ xuất kho.");
                }
                resolvedLotCode = lot.lotCode();
            } else {
                if (stockReservationRepository == null || stockBalanceRepository == null) {
                    throw new ConflictException("Không thể kiểm tra reservation kho.");
                }
                String requestedLotCode = optionalText(itemReq.lotCode());
                if (requestedLotCode == null) {
                    throw new IllegalArgumentException("Phải chọn mã lô từ reservation khi chưa có dòng phiếu xuất.");
                }
                StockReservation reservation = stockReservationRepository.findByIdAndWarehouseId(itemReq.reservationId(), sourceWarehouse.getId())
                        .orElseThrow(() -> new ConflictException("Không tìm thấy reservation phù hợp tại kho nguồn."));
                if (!order.getId().equals(reservation.getOrderId())) {
                    throw new ConflictException("Reservation không thuộc đơn hàng của OrderItem.");
                }
                if (reservation.getStatus() != StockReservation.Status.ACTIVE && reservation.getStatus() != StockReservation.Status.CONSUMED) {
                    throw new ConflictException("Reservation không còn hiệu lực (" + reservation.getStatus() + ").");
                }
                if (reservation.getStatus() == StockReservation.Status.ACTIVE
                        && reservation.getExpiresAt() != null && !reservation.getExpiresAt().isAfter(Instant.now())) {
                    throw new ConflictException("Reservation đã hết hạn.");
                }
                List<UUID> balanceIds = reservation.getLines().stream().map(StockReservation.Allocation::getBalanceId).toList();
                Map<UUID, StockBalance> balancesById = new HashMap<>();
                for (StockBalance b : stockBalanceRepository.findByWarehouseIdAndIdIn(sourceWarehouse.getId(), balanceIds)) {
                    balancesById.put(b.getId(), b);
                }
                BigDecimal reservedForLot = BigDecimal.ZERO;
                StockBalance matchedBalance = null;
                for (StockReservation.Allocation alloc : reservation.getLines()) {
                    StockBalance b = balancesById.get(alloc.getBalanceId());
                    if (b != null && requestedLotCode.equalsIgnoreCase(b.getLotCode())) {
                        matchedBalance = b;
                        reservedForLot = reservedForLot.add(alloc.getQuantityKg());
                    }
                }
                if (matchedBalance == null) {
                    throw new ConflictException("Reservation không chứa lô " + requestedLotCode + ".");
                }
                if (matchedBalance.isHeld()) {
                    throw new ConflictException("Lô " + matchedBalance.getLotCode() + " đang bị giữ/quarantine.");
                }
                if (reservation.getStatus() == StockReservation.Status.ACTIVE && matchedBalance.getQuantityKg().signum() <= 0) {
                    throw new ConflictException("Lô " + matchedBalance.getLotCode() + " đã hết tồn tại kho.");
                }
                var lot = warehouseLots.get(matchedBalance.getLotId());
                validateEligibleLot(lot);
                if (!sameProduct(orderItem, lot.productId())) {
                    throw new ConflictException("Lô " + lot.lotCode() + " không thuộc sản phẩm của OrderItem.");
                }
                String lotKey = orderItem.getId() + "|" + lot.lotCode().toUpperCase(Locale.ROOT);
                BigDecimal existingLotAllocated = shipmentItemRepository.sumActivePlannedQuantityByOrderItemIdAndLotCode(
                        orderItem.getId(), lot.lotCode());
                BigDecimal nextLotAllocated = existingLotAllocated
                        .add(batchOrderItemLotTotals.getOrDefault(lotKey, BigDecimal.ZERO))
                        .add(itemReq.plannedQuantity());
                if (nextLotAllocated.compareTo(reservedForLot) > 0) {
                    throw new ConflictException("Tổng phân bổ giữa các chuyến vượt quá số lượng đã giữ/xuất cho lô " + lot.lotCode() + ".");
                }
                batchOrderItemLotTotals.put(lotKey, batchOrderItemLotTotals.getOrDefault(lotKey, BigDecimal.ZERO).add(itemReq.plannedQuantity()));
                resolvedLotCode = lot.lotCode();
            }

            BigDecimal existingOrderItemAllocated = shipmentItemRepository.sumActivePlannedQuantityByOrderItemId(orderItem.getId());
            BigDecimal nextOrderItemAllocated = existingOrderItemAllocated
                    .add(batchOrderItemTotals.getOrDefault(orderItem.getId(), BigDecimal.ZERO))
                    .add(itemReq.plannedQuantity());
            BigDecimal orderedQty = parseOrderedQuantity(orderItem.getQty());
            if (orderedQty != null && nextOrderItemAllocated.compareTo(orderedQty) > 0) {
                throw new ConflictException("Tổng số lượng phân bổ các chuyến vượt quá số lượng đặt của OrderItem #" + orderItem.getId() + ".");
            }
            batchOrderItemTotals.put(orderItem.getId(), batchOrderItemTotals.getOrDefault(orderItem.getId(), BigDecimal.ZERO).add(itemReq.plannedQuantity()));

            String unit = optionalText(itemReq.unit()) != null ? itemReq.unit().trim() : "kg";
            prepared.add(new PreparedShipmentItem(
                    orderItem, sourceWarehouse, outboundLine, resolvedLotCode, optionalText(itemReq.qrCode()), itemReq.plannedQuantity(), unit
            ));
        }
        return prepared;
    }

    private void persistPreparedShipmentItems(Shipment shipment, List<PreparedShipmentItem> preparedItems) {
        if (preparedItems.isEmpty() || shipmentItemRepository == null) return;
        for (PreparedShipmentItem p : preparedItems) {
            ShipmentItem item = ShipmentItem.builder()
                    .shipment(shipment)
                    .orderItem(p.orderItem())
                    .sourceWarehouse(p.sourceWarehouse())
                    .productId(p.orderItem().getProductId())
                    .lotCode(p.lotCode())
                    .qrCode(p.qrCode())
                    .plannedQuantity(p.plannedQuantity())
                    .unit(p.unit())
                    .itemStatus(p.outboundLine() != null ? ShipmentItemStatus.READY_FOR_PICKUP : ShipmentItemStatus.ASSIGNED)
                    .build();
            ShipmentItem savedItem = shipmentItemRepository.save(item);
            if (p.outboundLine() != null && warehouseDocumentLineRepository != null) {
                p.outboundLine().setShipmentItem(savedItem);
                warehouseDocumentLineRepository.save(p.outboundLine());
            }
            p.orderItem().setFulfillmentStatus(OrderItemFulfillmentStatus.READY_FOR_DISPATCH);
            if (orderItemRepository != null) {
                orderItemRepository.save(p.orderItem());
            }
        }
    }

    private void validateShipmentItemsReadyToStart(Shipment shipment) {
        if (shipmentItemRepository == null || shipment.getId() == null) return;
        List<ShipmentItem> items = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipment.getId());
        if (items.isEmpty()) return;
        if (warehouseDocumentLineRepository == null) {
            throw new ConflictException("Không thể kiểm tra chứng từ xuất kho trước khi xuất phát.");
        }
        List<Long> itemIds = items.stream().map(ShipmentItem::getId).toList();
        Map<Long, List<WarehouseDocumentLine>> linesByItemId = new HashMap<>();
        for (WarehouseDocumentLine line : warehouseDocumentLineRepository.findWithDocumentByShipmentItemIds(itemIds)) {
            if (line.getShipmentItem() != null) {
                linesByItemId.computeIfAbsent(line.getShipmentItem().getId(), ignored -> new ArrayList<>()).add(line);
            }
        }
        for (ShipmentItem item : items) {
            List<WarehouseDocumentLine> lines = linesByItemId.getOrDefault(item.getId(), List.of());
            WarehouseDocumentLine validLine = lines.stream()
                    .filter(l -> l.getDocument() != null
                            && l.getDocument().getType() == WarehouseDocument.Type.OUTBOUND
                            && Set.of(WarehouseDocument.Status.CONFIRMED, WarehouseDocument.Status.HANDED_OVER).contains(l.getDocument().getStatus()))
                    .findFirst()
                    .orElseThrow(() -> new ConflictException("ShipmentItem #" + item.getId() + " chưa được liên kết chứng từ xuất kho hợp lệ."));
            var lot = warehouseLots.get(validLine.getLotId());
            validateEligibleLot(lot);
        }
    }

    private void synchronizeShipmentItemStatuses(
            Shipment shipment,
            String shipmentStatus,
            ReceiveShipmentRequest receiveRequest,
            Instant receivedAt
    ) {
        if (shipmentItemRepository == null || shipment.getId() == null) return;
        List<ShipmentItem> items = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipment.getId());
        if (items.isEmpty()) return;

        Map<Long, ReceiveShipmentRequest.ReceiveShipmentItemInput> inputsByItemId = new HashMap<>();
        if (receiveRequest != null && receiveRequest.items() != null) {
            for (ReceiveShipmentRequest.ReceiveShipmentItemInput input : receiveRequest.items()) {
                inputsByItemId.put(input.shipmentItemId(), input);
            }
        }

        for (ShipmentItem item : items) {
            if ("IN_TRANSIT".equals(shipmentStatus)) {
                item.setItemStatus(ShipmentItemStatus.IN_TRANSIT);
            } else if ("CANCELLED".equals(shipmentStatus)) {
                item.setItemStatus(ShipmentItemStatus.CANCELLED);
                // Unlink the outbound document line so the item can be re-allocated to a new shipment.
                if (warehouseDocumentLineRepository != null) {
                    List<Long> singletonId = List.of(item.getId());
                    for (WarehouseDocumentLine line : warehouseDocumentLineRepository.findWithDocumentByShipmentItemIds(singletonId)) {
                        line.setShipmentItem(null);
                        warehouseDocumentLineRepository.save(line);
                    }
                }
            } else if ("DELIVERED".equals(shipmentStatus) || "RECEIVED".equals(shipmentStatus)) {
                ReceiveShipmentRequest.ReceiveShipmentItemInput input = inputsByItemId.get(item.getId());
                if (input != null) {
                    BigDecimal damaged = input.damagedQuantity() == null ? BigDecimal.ZERO : input.damagedQuantity();
                    BigDecimal received = input.receivedQuantity();
                    item.setReceivedQuantity(received);
                    item.setDamagedQuantity(damaged);
                    if (optionalText(input.issueNote()) != null) {
                        item.setIssueNote(input.issueNote().trim());
                    }
                    item.setReceivedAt(receivedAt);
                    String explicit = optionalText(input.itemStatus());
                    if ("DAMAGED".equalsIgnoreCase(explicit) || damaged.signum() > 0) {
                        item.setItemStatus(ShipmentItemStatus.DAMAGED);
                    } else if ("PARTIAL".equalsIgnoreCase(explicit) || received.compareTo(item.getPlannedQuantity()) < 0) {
                        item.setItemStatus(ShipmentItemStatus.PARTIAL);
                    } else {
                        item.setItemStatus(ShipmentItemStatus.DELIVERED);
                    }
                } else {
                    if (item.getReceivedQuantity() == null || item.getReceivedQuantity().signum() == 0) {
                        item.setReceivedQuantity(item.getPlannedQuantity());
                    }
                    if (item.getReceivedAt() == null) item.setReceivedAt(receivedAt);
                    if (item.getDamagedQuantity() != null && item.getDamagedQuantity().signum() > 0) {
                        item.setItemStatus(ShipmentItemStatus.DAMAGED);
                    } else if (item.getReceivedQuantity().compareTo(item.getPlannedQuantity()) < 0) {
                        item.setItemStatus(ShipmentItemStatus.PARTIAL);
                    } else {
                        item.setItemStatus(ShipmentItemStatus.DELIVERED);
                    }
                }
            }
            shipmentItemRepository.save(item);
            refreshOrderItemFulfillment(item.getOrderItem());
        }
    }

    private void completeDeliveredOrder(Order order, Shipment shipment, String proofPhotoUrl) {
        if (proofPhotoUrl != null) {
            order.setDeliveryProofPhotoUrl(proofPhotoUrl);
        }
        if ("COD".equalsIgnoreCase(order.getPaymentMethod()) && codReconciliationService != null) {
            // Do not auto-mark COD as paid on shipment delivery; create reconciliation record instead.
            codReconciliationService.ensureForCodDelivery(order, shipment);
        } else {
            if (order.getPaidAt() == null) {
                order.setPaidAt(LocalDateTime.now());
            }
            if (order.getPaymentRef() == null && "COD".equalsIgnoreCase(order.getPaymentMethod())) {
                order.setPaymentRef("COD-PAID-" + order.getOrderCode());
            }
        }
        if (loyaltyService != null) {
            int basePts = com.example.myfullstackapp.service.LoyaltyService.resolveOrderBasePoints(order);
            if (basePts > 0) {
                loyaltyService.awardOrderPoints(
                        order.getUserEmail(),
                        order.getTotal() != null ? order.getTotal() : 0L,
                        order.getOrderCode(),
                        basePts
                );
            }
        }
    }

    private String resolveTemperatureRequirement(String productId) {
        // Return null when no data is available rather than fabricating a default value.
        if (productRepository == null || productId == null || productId.isBlank()) return null;
        String cleanId = productId.trim();
        if (cleanId.regionMatches(true, 0, "SKU:", 0, 4)) cleanId = cleanId.substring(4);
        try {
            return productRepository.findById(cleanId)
                    .map(Product::getTemperature)
                    .filter(t -> t != null && !t.isBlank())
                    .orElse(null);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static final java.util.regex.Pattern TEMP_RANGE_PATTERN = java.util.regex.Pattern.compile(
            "([+-]?\\d+(?:[.,]\\d+)?)\\s*(?:°\\s*[CFcf]|C|c)?\\s*(?:[-–~]|đến|to)\\s*([+-]?\\d+(?:[.,]\\d+)?)");
    private static final java.util.regex.Pattern TEMP_SINGLE_PATTERN = java.util.regex.Pattern.compile(
            "([+-]?\\d+(?:[.,]\\d+)?)");

    private void createTemperatureAlerts(Shipment shipment, Double measuredTemperature, String note) {
        if (measuredTemperature == null || shipmentItemRepository == null || shipmentChatService == null) return;
        List<ShipmentItem> items = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipment.getId());
        if (items.isEmpty()) return;

        Map<String, String> requirementsByProductId = new HashMap<>();
        if (productRepository != null) {
            List<String> cleanIds = items.stream()
                    .map(ShipmentItem::getProductId)
                    .filter(Objects::nonNull)
                    .map(String::trim)
                    .filter(id -> !id.isBlank())
                    .map(id -> id.regionMatches(true, 0, "SKU:", 0, 4) ? id.substring(4) : id)
                    .distinct()
                    .toList();
            if (!cleanIds.isEmpty()) {
                try {
                    for (Product product : productRepository.findAllById(cleanIds)) {
                        if (product.getId() != null && product.getTemperature() != null && !product.getTemperature().isBlank()) {
                            requirementsByProductId.put(product.getId(), product.getTemperature());
                        }
                    }
                } catch (RuntimeException ignored) {
                }
            }
        }

        for (ShipmentItem item : items) {
            String cleanId = item.getProductId() == null ? null : item.getProductId().trim();
            if (cleanId != null && cleanId.regionMatches(true, 0, "SKU:", 0, 4)) cleanId = cleanId.substring(4);
            String requirement = cleanId == null ? null : requirementsByProductId.get(cleanId);
            if (requirement == null) requirement = resolveTemperatureRequirement(item.getProductId());
            if (requirement == null) continue;

            double min;
            double max;
            java.util.regex.Matcher rangeMatcher = TEMP_RANGE_PATTERN.matcher(requirement);
            if (rangeMatcher.find()) {
                double a = Double.parseDouble(rangeMatcher.group(1).replace(',', '.'));
                double b = Double.parseDouble(rangeMatcher.group(2).replace(',', '.'));
                min = Math.min(a, b);
                max = Math.max(a, b);
            } else {
                java.util.regex.Matcher singleMatcher = TEMP_SINGLE_PATTERN.matcher(requirement);
                if (!singleMatcher.find()) continue;
                min = Double.parseDouble(singleMatcher.group(1).replace(',', '.'));
                max = min;
            }
            if (measuredTemperature < min || measuredTemperature > max) {
                shipmentChatService.createTemperatureAlert(shipment, item, measuredTemperature, requirement, note);
            }
        }
    }

    private String resolveTraceabilityUrl(String lotCode, String qrCode) {
        try {
            if (lotCode != null && !lotCode.isBlank()) {
                return "/traceability?batch=" + java.net.URLEncoder.encode(lotCode.trim(), java.nio.charset.StandardCharsets.UTF_8);
            }
            if (qrCode != null && !qrCode.isBlank()) {
                return "/qr/" + java.net.URLEncoder.encode(qrCode.trim(), java.nio.charset.StandardCharsets.UTF_8);
            }
        } catch (RuntimeException ignored) {
        }
        return null;
    }

    private List<ShipmentReceiptResponse.OutboundDocumentTrace> outboundTracesForShipment(Long shipmentId) {
        if (shipmentItemRepository == null || warehouseDocumentLineRepository == null || shipmentId == null) {
            return List.of();
        }
        List<ShipmentItem> items = shipmentItemRepository.findByShipmentIdOrderByIdAsc(shipmentId);
        if (items.isEmpty()) return List.of();
        List<Long> itemIds = items.stream().map(ShipmentItem::getId).toList();
        Map<UUID, WarehouseDocument> docsById = new LinkedHashMap<>();
        Map<UUID, List<Long>> itemIdsByDoc = new LinkedHashMap<>();
        for (WarehouseDocumentLine line : warehouseDocumentLineRepository.findWithDocumentByShipmentItemIds(itemIds)) {
            WarehouseDocument doc = line.getDocument();
            if (doc == null || line.getShipmentItem() == null) continue;
            docsById.putIfAbsent(doc.getId(), doc);
            itemIdsByDoc.computeIfAbsent(doc.getId(), ignored -> new ArrayList<>()).add(line.getShipmentItem().getId());
        }
        return docsById.values().stream()
                .map(doc -> new ShipmentReceiptResponse.OutboundDocumentTrace(
                        doc.getId(),
                        doc.getReservationId(),
                        doc.getWarehouseId(),
                        doc.getStatus().name(),
                        doc.getHandoverReference(),
                        doc.getHandedOverAt(),
                        itemIdsByDoc.getOrDefault(doc.getId(), List.of())
                ))
                .toList();
    }

    private void validateEligibleLot(com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotSummary lot) {
        if (lot == null) {
            throw new ConflictException("Không tìm thấy lô hàng trong kho.");
        }
        if ("QUARANTINE".equalsIgnoreCase(lot.status()) || !"APPROVED".equals(lot.status())) {
            throw new ConflictException("Lô " + lot.lotCode() + " không đủ điều kiện xuất (chưa duyệt hoặc đang quarantine).");
        }
        if (WarehouseExpiryPolicy.expired(lot.expiryDate(), InventoryService.today())) {
            throw new ConflictException("Lô " + lot.lotCode() + " đã hết hạn sử dụng.");
        }
    }

    private void autoLinkWarehouseOutboundDocuments(
            Shipment shipment,
            List<Order> claimedOrders,
            List<PreparedShipmentItem> preparedItems,
            String actorEmail
    ) {
        if (warehouseDocuments == null || shipment == null || shipment.getId() == null) return;
        UUID targetWarehouseId = shipment.getOriginWarehouseId();
        if (targetWarehouseId == null && preparedItems != null && !preparedItems.isEmpty()) {
            List<UUID> whIds = preparedItems.stream()
                    .map(p -> p.sourceWarehouse().getId())
                    .distinct()
                    .toList();
            if (whIds.size() == 1) {
                targetWarehouseId = whIds.getFirst();
            }
        }
        Set<UUID> touchedDocIds = new HashSet<>();
        if (preparedItems != null) {
            for (PreparedShipmentItem p : preparedItems) {
                if (p.outboundLine() == null || p.outboundLine().getDocument() == null) continue;
                WarehouseDocument doc = p.outboundLine().getDocument();
                if (!touchedDocIds.add(doc.getId())) continue;
                if (doc.getType() == WarehouseDocument.Type.OUTBOUND
                        && doc.getHandoverShipment() == null
                        && (doc.getStatus() == WarehouseDocument.Status.CONFIRMED
                                || doc.getStatus() == WarehouseDocument.Status.HANDED_OVER)) {
                    attachOutboundDocumentToShipment(doc, shipment, p.orderItem().getOrder(), actorEmail);
                }
            }
        }
        if (targetWarehouseId == null || stockReservationRepository == null || claimedOrders == null || claimedOrders.isEmpty()) {
            return;
        }
        for (Order order : claimedOrders) {
            if (order.getId() == null) continue;
            List<StockReservation> reservations = stockReservationRepository.findByOrderId(order.getId());
            if (reservations == null || reservations.isEmpty()) continue;
            for (StockReservation reservation : reservations) {
                if (!targetWarehouseId.equals(reservation.getWarehouseId())) continue;
                List<WarehouseDocument> docs = warehouseDocuments
                        .findByReservationIdAndTypeAndHandoverShipmentIsNull(
                                reservation.getId(), WarehouseDocument.Type.OUTBOUND);
                if (docs == null || docs.isEmpty()) continue;
                for (WarehouseDocument doc : docs) {
                    if (!touchedDocIds.add(doc.getId())) continue;
                    if (doc.getStatus() == WarehouseDocument.Status.CONFIRMED
                            || doc.getStatus() == WarehouseDocument.Status.HANDED_OVER) {
                        attachOutboundDocumentToShipment(doc, shipment, order, actorEmail);
                    }
                }
            }
        }
    }

    private void attachOutboundDocumentToShipment(
            WarehouseDocument doc,
            Shipment shipment,
            Order order,
            String actorEmail
    ) {
        if (doc.getStatus() == WarehouseDocument.Status.CONFIRMED) {
            doc.setStatus(WarehouseDocument.Status.HANDED_OVER);
            if (doc.getHandoverReference() == null || doc.getHandoverReference().isBlank()) {
                String refSuffix = order != null && order.getOrderCode() != null
                        ? order.getOrderCode().trim()
                        : doc.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT);
                doc.setHandoverReference("BB-" + refSuffix);
            }
            if (doc.getHandoverBy() == null || doc.getHandoverBy().isBlank()) {
                doc.setHandoverBy(actorEmail);
            }
            if (doc.getHandedOverAt() == null) {
                doc.setHandedOverAt(Instant.now());
            }
        }
        doc.setHandoverShipment(shipment);
        warehouseDocuments.saveAndFlush(doc);
        if ((shipment.getLotCode() == null || shipment.getLotCode().isBlank())
                && doc.getLines() != null && !doc.getLines().isEmpty()) {
            try {
                var lot = warehouseLots.get(doc.getLines().getFirst().getLotId());
                if (lot != null && lot.lotCode() != null && !lot.lotCode().isBlank()) {
                    shipment.setLotCode(lot.lotCode());
                    shipmentRepository.save(shipment);
                }
            } catch (RuntimeException ignored) {
                // Best-effort enrichment for shipment lot display
            }
        }
    }

    private void releaseLinksOnCancellation(Shipment shipment) {
        if (shipment == null || shipment.getId() == null) return;
        if (warehouseDocuments != null) {
            List<WarehouseDocument> linkedDocs = warehouseDocuments.findByHandoverShipmentId(shipment.getId());
            if (linkedDocs != null) {
                for (WarehouseDocument doc : linkedDocs) {
                    doc.setHandoverShipment(null);
                    warehouseDocuments.saveAndFlush(doc);
                }
            }
        }
        List<Order> linkedOrders = lockedOrders(shipment);
        if (linkedOrders.isEmpty()) return;
        for (Order order : linkedOrders) {
            String currentStatus = OrderStatusRules.normalize(order.getStatus());
            if (Set.of("CANCELLED", "CANCELED", "DELIVERED", "COMPLETED", "REFUNDED").contains(currentStatus)) {
                continue;
            }
            List<Shipment> otherActive = shipmentRepository.findActiveShipmentsForOrderCode(order.getOrderCode())
                    .stream()
                    .filter(s -> !Objects.equals(s.getId(), shipment.getId()))
                    .toList();
            Shipment fallback = otherActive.isEmpty() ? null : otherActive.getFirst();
            if (shipment.getShipmentCode() != null
                    && shipment.getShipmentCode().equalsIgnoreCase(order.getShipmentCode())) {
                order.setShipmentCode(fallback != null ? fallback.getShipmentCode() : null);
            }
            if (shipment.getDistributorEmail() != null
                    && shipment.getDistributorEmail().equalsIgnoreCase(order.getDistributorEmail())) {
                boolean sameDistRemaining = otherActive.stream()
                        .anyMatch(s -> shipment.getDistributorEmail().equalsIgnoreCase(s.getDistributorEmail()));
                if (!sameDistRemaining) {
                    order.setDistributorEmail(fallback != null ? fallback.getDistributorEmail() : null);
                    order.setDriverName(fallback != null ? fallback.getDriverName() : null);
                    order.setDriverPhone(fallback != null ? fallback.getDriverPhone() : null);
                }
            }
            if (orderItemRepository != null && shipmentItemRepository != null && order.getItems() != null) {
                for (OrderItem oi : order.getItems()) {
                    List<ShipmentItem> remainingActive = shipmentItemRepository.findByOrderItemIdOrderByCreatedAtAsc(oi.getId())
                            .stream()
                            .filter(si -> si.getItemStatus() != ShipmentItemStatus.CANCELLED
                                    && si.getShipment() != null
                                    && !Objects.equals(si.getShipment().getId(), shipment.getId())
                                    && !"CANCELLED".equalsIgnoreCase(si.getShipment().getStatus()))
                            .toList();
                    if (remainingActive.isEmpty()
                            && (oi.getFulfillmentStatus() == OrderItemFulfillmentStatus.READY_FOR_DISPATCH
                                    || oi.getFulfillmentStatus() == OrderItemFulfillmentStatus.SHIPPING)) {
                        oi.setFulfillmentStatus(OrderItemFulfillmentStatus.PENDING_WAREHOUSE);
                        orderItemRepository.save(oi);
                    }
                }
            }
            if (otherActive.isEmpty() && "SHIPPING".equals(currentStatus)) {
                order.setStatus(order.getPaidAt() != null ? "PAID" : "CONFIRMED");
            }
            orderRepository.save(order);
        }
    }

    private boolean sameProduct(OrderItem orderItem, String lotProductId) {
        if (orderItem == null) return false;
        if (sameProduct(orderItem.getProductId(), lotProductId)) return true;
        if (lotProductId == null || lotProductId.isBlank()) return false;
        String lot = lotProductId.trim();
        if (lot.regionMatches(true, 0, "SKU:", 0, 4)) return false;
        if (orderItem.getLegacyStockName() != null && lot.equalsIgnoreCase(orderItem.getLegacyStockName().trim())) {
            return true;
        }
        return orderItem.getName() != null && lot.equalsIgnoreCase(orderItem.getName().trim());
    }

    private boolean sameProduct(String itemProductId, String lotProductId) {
        if (itemProductId == null || itemProductId.isBlank() || lotProductId == null || lotProductId.isBlank()) {
            return false;
        }
        String item = itemProductId.trim();
        String lot = lotProductId.trim();
        if (lot.regionMatches(true, 0, "SKU:", 0, 4)) lot = lot.substring(4);
        return item.equalsIgnoreCase(lot);
    }

    private BigDecimal parseOrderedQuantity(String qtyText) {
        if (qtyText == null || qtyText.isBlank()) return null;
        String numeric = qtyText.trim().replaceAll("[^0-9.,]", "").replace(",", ".");
        if (numeric.isBlank()) return null;
        try {
            BigDecimal parsed = new BigDecimal(numeric);
            return parsed.signum() > 0 ? parsed : null;
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private List<String> mergeOrderCodes(List<String> explicitCodes, List<PreparedShipmentItem> preparedItems) {
        LinkedHashSet<String> merged = new LinkedHashSet<>(explicitCodes);
        for (PreparedShipmentItem p : preparedItems) {
            if (p.orderItem().getOrder() != null && p.orderItem().getOrder().getOrderCode() != null) {
                merged.add(p.orderItem().getOrder().getOrderCode().trim().toUpperCase(Locale.ROOT));
            }
        }
        return List.copyOf(merged);
    }
}
