package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.*;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.entity.WarehouseDocument.*;
import com.example.myfullstackapp.exception.*;
import com.example.myfullstackapp.repository.*;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.*;

@Service
@RequiredArgsConstructor
public class WarehouseDocumentService {
    @Autowired(required = false)
    private WarehouseCustomerOrderSyncService customerOrderSync;

    private final InventoryService inventory;
    private final FefoAllocationService fefo;
    private final StockReservationService reservationService;
    private final WarehouseDocumentRepository documents;
    private final StockMovementRepository movements;
    private final WarehouseLotQuery lots;
    private final StockBalanceRepository balances;
    private final QualityInspectionRepository inspections;
    private final ShipmentRepository shipments;
    private final ShipmentItemRepository shipmentItems;
    private final OrderRepository orders;
    private final FarmerWarehouseInventoryService farmerInventory;
    private final DistributorShipmentService distributorShipments;

    @Autowired(required = false)
    private ApplicationEventPublisher eventPublisher;

    @Value("${warehouse.security.maker-checker-enabled:true}")
    private boolean makerCheckerEnabled = true;

    void setMakerCheckerEnabled(boolean makerCheckerEnabled) {
        this.makerCheckerEnabled = makerCheckerEnabled;
    }

    @Transactional
    public DocumentView create(UUID warehouseId, Type type, DocumentInput input, String actor) {
        inventory.lock(warehouseId, input.targetWarehouseId());
        var document = new WarehouseDocument();
        document.setWarehouseId(warehouseId);
        document.setType(type);
        document.setCreatedBy(actor);
        populateDraft(document, warehouseId, type, input);
        return view(documents.saveAndFlush(document));
    }

    @Transactional
    public DocumentView updateDraft(UUID warehouseId, UUID id, DocumentInput input) {
        var initial =
                documents
                        .findLockScopeByIdAndWarehouseId(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (!warehouseId.equals(initial.getWarehouseId()))
            throw new ConflictException("Only the source warehouse can update this document");
        inventory.lock(warehouseId, input.targetWarehouseId());
        var document =
                documents
                        .findScopedForUpdate(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (!warehouseId.equals(document.getWarehouseId()))
            throw new ConflictException("Only the source warehouse can update this document");
        if (document.getStatus() != Status.DRAFT)
            throw new ConflictException(
                    "Document is " + document.getStatus() + "; only DRAFT documents can be updated");
        if (document.getReservationId() != null
                && input.reservationId() != null
                && !document.getReservationId().equals(input.reservationId())) {
            throw new ConflictException("Cannot change reservation on an existing draft");
        }
        document.setInTransit(false);
        document.setHandoverShipment(null);
        document.getLines().clear();
        documents.flush();
        populateDraft(document, warehouseId, document.getType(), input);
        return view(documents.saveAndFlush(document));
    }

    private void populateDraft(
            WarehouseDocument document, UUID warehouseId, Type type, DocumentInput input) {
        if (type != Type.TRANSFER && input.targetWarehouseId() != null)
            throw new IllegalArgumentException("Destination is only used for transfers");
        if (type == Type.TRANSFER && input.targetWarehouseId() == null)
            throw new IllegalArgumentException("Transfer destination is required");
        if (type == Type.TRANSFER) {
            Warehouse targetWarehouse = inventory.requireWarehouse(input.targetWarehouseId());
            if (!targetWarehouse.isActive()) {
                throw new ConflictException("Target warehouse is inactive");
            }
        }
        if (type != Type.OUTBOUND && input.reservationId() != null)
            throw new IllegalArgumentException("Reservations are only used for outbound");
        if ((type == Type.COUNT
                        || type == Type.ADJUSTMENT
                        || type == Type.RETURN_IN
                        || type == Type.DISPOSAL)
                && (input.note() == null || input.note().isBlank()))
            throw new IllegalArgumentException(
                    "Count, adjustment, return-in and disposal require a reason");
        document.setTargetWarehouseId(input.targetWarehouseId());
        if (input.reservationId() != null || document.getReservationId() == null) {
            document.setReservationId(input.reservationId());
        }
        document.setNote(input.note());
        boolean interWarehouseInTransit =
                type == Type.TRANSFER
                        && !warehouseId.equals(input.targetWarehouseId())
                        && Boolean.TRUE.equals(input.inTransit());
        if (interWarehouseInTransit) {
            document.setInTransit(true);
        }
        if (input.shipmentCode() != null && !input.shipmentCode().isBlank()) {
            if (interWarehouseInTransit) {
                document.setHandoverShipment(shipmentForHandover(document, input.shipmentCode()));
            } else if (type == Type.RETURN_IN) {
                document.setHandoverShipment(requireShipment(input.shipmentCode().trim()));
            } else if (type != Type.INBOUND) {
                throw new ConflictException(
                        "Chỉ phiếu nhập, hoàn nhập và chuyển kho có vận chuyển mới được gắn chuyến.");
            }
        }
        Set<String> keys = new HashSet<>();
        for (var inputLine : input.lines()) {
            boolean count = type == Type.COUNT || type == Type.ADJUSTMENT;
            boolean allowExpiredOrHeld = count || type == Type.RETURN_IN || type == Type.DISPOSAL;
            boolean requireActiveLocation = !count && type != Type.DISPOSAL;
            BigDecimal damaged = inputLine.safeDamagedKg();
            if (damaged.signum() > 0 && type != Type.INBOUND)
                throw new IllegalArgumentException("Số lượng hàng hỏng/lỗi chỉ áp dụng cho phiếu nhập kho");
            if (type == Type.INBOUND) {
                if (inputLine.quantityKg().signum() < 0 || damaged.signum() < 0
                        || inputLine.quantityKg().add(damaged).signum() <= 0)
                    throw new IllegalArgumentException(
                            "Phiếu nhập cần có tổng khối lượng thực nhận và hàng hỏng lớn hơn 0");
                if (damaged.signum() > 0
                        && (inputLine.defectReason() == null || inputLine.defectReason().isBlank())
                        && (input.note() == null || input.note().isBlank()))
                    throw new IllegalArgumentException(
                            "Khi có hàng hư hỏng/lỗi, vui lòng nhập rõ lý do để gửi thông báo cho Nông trại");
            } else if (!count && inputLine.quantityKg().signum() <= 0)
                throw new IllegalArgumentException("Movement quantity must be positive");
            inventory.location(warehouseId, inputLine.locationId(), requireActiveLocation);
            var lot =
                    allowExpiredOrHeld
                            ? countLot(warehouseId, inputLine.locationId(), inputLine.lotId())
                            : lots.get(inputLine.lotId());
            if (type == Type.INBOUND) {
                lots.assertLotRoutedToWarehouse(lot.id(), inventory.requireWarehouse(warehouseId));
            }
            if (!keys.add(key(inputLine.locationId(), lot.id())))
                throw new IllegalArgumentException("Duplicate lot/location line");
            if (!allowExpiredOrHeld) requireEligible(lot);
            if (type == Type.TRANSFER) {
                if (interWarehouseInTransit) {
                    if (inputLine.targetLocationId() != null) {
                        inventory.location(
                                input.targetWarehouseId(), inputLine.targetLocationId(), true);
                    }
                } else {
                    if (inputLine.targetLocationId() == null)
                        throw new IllegalArgumentException("Destination location is required");
                    inventory.location(
                            input.targetWarehouseId(), inputLine.targetLocationId(), true);
                    if (warehouseId.equals(input.targetWarehouseId())
                            && inputLine.locationId().equals(inputLine.targetLocationId()))
                        throw new IllegalArgumentException(
                                "Source and destination locations must differ");
                }
            } else if (inputLine.targetLocationId() != null)
                throw new IllegalArgumentException(
                        "Destination location is only used for transfers");
            var line = new WarehouseDocumentLine();
            line.setDocument(document);
            line.setLotId(lot.id());
            line.setLocationId(inputLine.locationId());
            line.setTargetLocationId(inputLine.targetLocationId());
            line.setQuantityKg(inputLine.quantityKg());
            line.setDamagedKg(damaged);
            line.setDefectReason(
                    inputLine.defectReason() != null && !inputLine.defectReason().isBlank()
                            ? inputLine.defectReason().trim()
                            : (damaged.signum() > 0 && input.note() != null ? input.note().trim() : null));
            line.setDefectEvidenceUrl(
                    damaged.signum() > 0 && inputLine.defectEvidenceUrl() != null && !inputLine.defectEvidenceUrl().isBlank()
                            ? inputLine.defectEvidenceUrl().trim()
                            : null);
            if (count) {
                var balance = inventory.find(warehouseId, line.getLocationId(), line.getLotId());
                line.setExpectedKg(
                        balance.map(StockBalance::getQuantityKg).orElse(BigDecimal.ZERO));
                line.setExpectedVersion(balance.map(StockBalance::getVersion).orElse(-1L));
            }
            document.getLines().add(line);
        }
        if (type == Type.INBOUND && input.shipmentCode() != null && !input.shipmentCode().isBlank()) {
            var lotIds = document.getLines().stream().map(WarehouseDocumentLine::getLotId).distinct().toList();
            if (lotIds.size() != 1)
                throw new ConflictException("Phiếu nhập gắn chuyến phải gồm đúng một lô thu hoạch.");
            var shipment = requireShipment(input.shipmentCode().trim());
            requireInboundMatch(shipment, lots.get(lotIds.getFirst()).lotCode(),
                    inventory.requireWarehouse(warehouseId));
            document.setHandoverShipment(shipment);
        }
    }

    @Transactional
    public DocumentView confirm(UUID warehouseId, UUID id, String actor) {
        // Read lock scope before taking warehouse locks; reload document after the locks.
        var initial =
                documents
                        .findLockScopeByIdAndWarehouseId(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        inventory.lock(initial.getWarehouseId(), initial.getTargetWarehouseId());
        // Lock the document too: another transaction may have confirmed it while waiting for the
        // warehouse.
        var document =
                documents
                        .findScopedForUpdate(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (document.getStatus() == Status.CONFIRMED || document.getStatus() == Status.HANDED_OVER)
            return view(document);
        if (document.getStatus() == Status.RECEIVED) return view(document);
        if (document.getStatus() == Status.IN_TRANSIT) {
            if (warehouseId.equals(document.getWarehouseId())) return view(document);
            return receiveTransfer(
                    warehouseId,
                    id,
                    new TransferReceiveInput(
                            document.getLines().stream()
                                    .map(
                                            line ->
                                                    new TransferReceiveLine(
                                                            line.getId(), line.getQuantityKg()))
                                    .toList(),
                            "Received remaining transfer"),
                    actor);
        }
        if (!warehouseId.equals(document.getWarehouseId()))
            throw new ConflictException("Only the source warehouse can confirm this draft");
        if (document.getStatus() != Status.DRAFT)
            throw new ConflictException(
                    "Document is in status "
                            + document.getStatus()
                            + "; only DRAFT documents can be confirmed");
        Type type = document.getType();
        if (makerCheckerEnabled
                && (type == Type.DISPOSAL || type == Type.ADJUSTMENT)
                && document.getCreatedBy() != null
                && actor != null
                && document.getCreatedBy().trim().equalsIgnoreCase(actor.trim())
                && !isAdminActor()) {
            throw new ConflictException(
                    "Nguyên tắc 2 người duyệt (Maker-Checker): người lập phiếu Điều chỉnh / Xuất"
                            + " hủy không thể tự xác nhận; cần Quản lý kho hoặc nhân sự khác xác"
                            + " nhận.");
        }
        if (type != Type.COUNT
                && type != Type.ADJUSTMENT
                && type != Type.DISPOSAL
                && !inventory.requireWarehouse(warehouseId).isActive())
            throw new ConflictException("Warehouse is inactive");
        Map<String, LotSummary> lotData = new HashMap<>();
        // Stable lot order serializes receipts of the same harvest across different warehouses.
        for (String lotId :
                document.getLines().stream()
                        .map(WarehouseDocumentLine::getLotId)
                        .distinct()
                        .sorted()
                        .toList()) {
            if (type == Type.INBOUND || type == Type.OUTBOUND || type == Type.TRANSFER) {
                lotData.put(
                        lotId, type == Type.INBOUND ? lots.lockForReceipt(lotId) : lots.get(lotId));
            }
        }
        Shipment inboundShipment = null;
        if (type == Type.INBOUND && document.getHandoverShipment() != null) {
            inboundShipment = requireShipment(document.getHandoverShipment().getShipmentCode());
            requireInboundMatch(inboundShipment, lotData.values().iterator().next().lotCode(),
                    inventory.requireWarehouse(warehouseId));
        }
        if (type == Type.INBOUND) {
            Warehouse currentWh = inventory.requireWarehouse(warehouseId);
            for (String lotId : lotData.keySet()) {
                lots.assertLotRoutedToWarehouse(lotId, currentWh);
            }
            validateInboundQuantities(document, lotData, inboundShipment);
        }
        if (type == Type.OUTBOUND) validateOutbound(document, lotData);
        if (type == Type.TRANSFER) {
            if (document.getHandoverShipment() != null) {
                Shipment shipment = requireShipment(document.getHandoverShipment().getShipmentCode());
                requireTransferDestination(shipment, document.getTargetWarehouseId());
            }
            boolean interWarehouse = !warehouseId.equals(document.getTargetWarehouseId());
            boolean requiresTransit =
                    interWarehouse
                            && (Boolean.TRUE.equals(document.getInTransit())
                                    || document.getHandoverReference() != null);
            if (!requiresTransit) {
                Map<UUID, BigDecimal> targetLocationDemands = new HashMap<>();
                for (var line : document.getLines()) {
                    if (line.getTargetLocationId() == null) {
                        throw new ConflictException("Target location is required for transfer");
                    }
                    targetLocationDemands.merge(
                            line.getTargetLocationId(), line.getQuantityKg(), BigDecimal::add);
                }
                for (var entry : targetLocationDemands.entrySet()) {
                    if (interWarehouse) {
                        inventory.checkCapacity(
                                document.getTargetWarehouseId(), entry.getKey(), entry.getValue());
                    } else {
                        inventory.checkLocationCapacity(
                                document.getTargetWarehouseId(), entry.getKey(), entry.getValue());
                    }
                }
            }
        }
        for (var line : document.getLines()) {
            var lot = lotData.get(line.getLotId());
            BigDecimal quantity = line.getQuantityKg();
            switch (type) {
                case INBOUND -> {
                    requireEligible(lot);
                    if (quantity.signum() > 0) {
                        inventory.change(
                                warehouseId,
                                line.getLocationId(),
                                lot,
                                quantity,
                                id,
                                "INBOUND",
                                actor,
                                null);
                    }
                }
                case OUTBOUND -> {
                    requireEligible(lot);
                    inventory.location(warehouseId, line.getLocationId(), true);
                    inventory.change(
                            warehouseId,
                            line.getLocationId(),
                            lot,
                            quantity.negate(),
                            id,
                            "OUTBOUND",
                            actor,
                            document.getReservationId());
                }
                case TRANSFER -> {
                    requireEligible(lot);
                    inventory.location(warehouseId, line.getLocationId(), true);
                    inventory.change(
                            warehouseId,
                            line.getLocationId(),
                            lot,
                            quantity.negate(),
                            id,
                            "TRANSFER_OUT",
                            actor,
                            null);
                    boolean interWarehouse = !warehouseId.equals(document.getTargetWarehouseId());
                    boolean requiresTransit =
                            interWarehouse
                                    && (Boolean.TRUE.equals(document.getInTransit())
                                            || document.getHandoverReference() != null);
                    if (!requiresTransit) {
                        inventory.change(
                                document.getTargetWarehouseId(),
                                line.getTargetLocationId(),
                                lot,
                                quantity,
                                id,
                                "TRANSFER_IN",
                                actor,
                                null);
                        line.setReceivedQuantityKg(quantity);
                    }
                }
                case COUNT, ADJUSTMENT -> {
                    var current =
                            inventory.find(warehouseId, line.getLocationId(), line.getLotId());
                    long version = current.map(StockBalance::getVersion).orElse(-1L);
                    if (version != line.getExpectedVersion())
                        throw new ConflictException(
                                "Stock changed after count snapshot; create a fresh count");
                    BigDecimal delta =
                            quantity.subtract(
                                    current.map(StockBalance::getQuantityKg)
                                            .orElse(BigDecimal.ZERO));
                    if (delta.signum() != 0) {
                        lot =
                                current.map(this::lotSnapshot)
                                        .orElseGet(() -> lots.get(line.getLotId()));
                        inventory.change(
                                warehouseId,
                                line.getLocationId(),
                                lot,
                                delta,
                                id,
                                type.name(),
                                actor,
                                null);
                    }
                }
                case RETURN_IN -> {
                    lot = countLot(warehouseId, line.getLocationId(), line.getLotId());
                    lotData.putIfAbsent(line.getLotId(), lot);
                    var returnedBalance =
                            inventory.change(
                                    warehouseId,
                                    line.getLocationId(),
                                    lot,
                                    quantity,
                                    id,
                                    "RETURN_IN",
                                    actor,
                                    null);
                    // Returned goods MUST pass KCS before becoming allocatable to customer orders.
                    if (!returnedBalance.isHeld()) {
                        returnedBalance.setHeld(true);
                        balances.saveAndFlush(returnedBalance);
                    }
                    var inspection = new QualityInspection();
                    inspection.setWarehouseId(warehouseId);
                    inspection.setBalanceId(returnedBalance.getId());
                    inspection.setHeld(true);
                    inspection.setNote(
                            "Hoàn nhập giao thất bại/trả hàng (RETURN_IN) — tự động giữ chờ kiểm"
                                    + " định KCS: "
                                    + document.getNote());
                    inspection.setActor(actor);
                    inspections.save(inspection);
                }
                case DISPOSAL -> {
                    lot = countLot(warehouseId, line.getLocationId(), line.getLotId());
                    lotData.putIfAbsent(line.getLotId(), lot);
                    inventory.change(
                            warehouseId,
                            line.getLocationId(),
                            lot,
                            quantity.negate(),
                            id,
                            "DISPOSAL",
                            actor,
                            null);
                }
            }
        }
        if (document.getReservationId() != null) {
            Map<UUID, BigDecimal> dispatched = new HashMap<>();
            for (var line : document.getLines()) {
                var balance =
                        inventory
                                .find(warehouseId, line.getLocationId(), line.getLotId())
                                .orElseThrow(
                                        () ->
                                                new ResourceNotFoundException(
                                                        "Stock balance not found"));
                dispatched.merge(balance.getId(), line.getQuantityKg(), BigDecimal::add);
            }
            reservationService.consume(warehouseId, document.getReservationId(), dispatched);
        }
        boolean isInterTransit =
                document.getType() == Type.TRANSFER
                        && !warehouseId.equals(document.getTargetWarehouseId())
                        && (Boolean.TRUE.equals(document.getInTransit())
                                || document.getHandoverReference() != null);
        if (isInterTransit) {
            document.setStatus(Status.IN_TRANSIT);
        } else {
            document.setStatus(Status.CONFIRMED);
            if (document.getType() == Type.TRANSFER) {
                document.setReceivedAt(Instant.now());
                document.setReceivedBy(actor);
            }
        }
        document.setConfirmedAt(Instant.now());
        document.setConfirmedBy(actor);
        var saved = documents.saveAndFlush(document);
        if (type != Type.OUTBOUND || document.getReservationId() == null) {
            farmerInventory.syncHarvestLotsFromWarehouse(
                    saved.getLines().stream().map(WarehouseDocumentLine::getLotId).toList());
        }
        if (!lotData.isEmpty()) {
            String warehouseName = inventory.requireWarehouse(warehouseId).getName();
            List<String> lotCodes = lotData.values().stream()
                    .map(LotSummary::lotCode)
                    .filter(code -> code != null && !code.isBlank())
                    .distinct()
                    .toList();
            if (!lotCodes.isEmpty()) {
                if (type == Type.INBOUND) {
                    List<WarehouseLotInboundEvent.LotReceiptSummary> summaries = new ArrayList<>();
                    List<String> fullyReceived = new ArrayList<>();
                    for (LotSummary lot : lotData.values()) {
                        if (lot.lotCode() == null || lot.lotCode().isBlank()) continue;
                        BigDecimal declared = initialKg(lot);
                        BigDecimal receiptGood = BigDecimal.ZERO;
                        BigDecimal receiptDamaged = BigDecimal.ZERO;
                        List<String> reasons = new ArrayList<>();
                        List<String> racks = new ArrayList<>();
                        String evidenceUrl = null;
                        for (var line : saved.getLines()) {
                            if (!lot.id().equals(line.getLotId())) continue;
                            receiptGood = receiptGood.add(line.getQuantityKg());
                            if (line.getDamagedKg() != null) {
                                receiptDamaged = receiptDamaged.add(line.getDamagedKg());
                            }
                            if (line.getDefectReason() != null && !line.getDefectReason().isBlank()) {
                                reasons.add(line.getDefectReason().trim());
                            }
                            if (evidenceUrl == null && line.getDefectEvidenceUrl() != null && !line.getDefectEvidenceUrl().isBlank()) {
                                evidenceUrl = line.getDefectEvidenceUrl().trim();
                            }
                            try {
                                var loc = inventory.location(warehouseId, line.getLocationId(), false);
                                String zLabel = loc.getZone() != null ? "[" + loc.getZone().getCode() + "] " : "";
                                racks.add(zLabel + loc.getCode());
                            } catch (Exception ignored) {
                            }
                        }
                        BigDecimal totalGood = movements.totalReceived(lot.id());
                        if (totalGood == null) totalGood = receiptGood;
                        BigDecimal totalDamaged = documents.totalConfirmedDamagedKg(lot.id());
                        if (totalDamaged == null) totalDamaged = receiptDamaged;
                        boolean complete = totalGood.add(totalDamaged).compareTo(declared) >= 0;
                        if (complete) fullyReceived.add(lot.lotCode());
                        String reason = reasons.isEmpty()
                                ? (saved.getNote() != null ? saved.getNote().trim() : null)
                                : String.join("; ", reasons.stream().distinct().toList());
                        String rackSummary = racks.isEmpty() ? null : String.join(", ", racks.stream().distinct().toList());
                        summaries.add(
                                new WarehouseLotInboundEvent.LotReceiptSummary(
                                        lot.lotCode(),
                                        declared,
                                        receiptGood,
                                        receiptDamaged,
                                        totalGood,
                                        totalDamaged,
                                        reason,
                                        rackSummary,
                                        complete,
                                        evidenceUrl));
                    }
                    fullyReceived = fullyReceived.stream().distinct().toList();
                    if (inboundShipment != null && inboundShipment.getPlannedQuantityKg() != null) {
                        distributorShipments.recordPlannedWarehouseReceipt(inboundShipment, warehouseName,
                                inboundAccountedQuantity(saved), saved.getId());
                    } else {
                        completeInboundShipments(saved, inventory.requireWarehouse(warehouseId), fullyReceived);
                    }
                    if (eventPublisher != null)
                        eventPublisher.publishEvent(
                                new WarehouseLotInboundEvent(
                                        warehouseName, actor, lotCodes, fullyReceived, summaries));
                } else if (eventPublisher != null
                        && (type == Type.OUTBOUND
                                || type == Type.TRANSFER
                                || type == Type.RETURN_IN
                                || type == Type.DISPOSAL)) {
                    String targetName = type == Type.TRANSFER && document.getTargetWarehouseId() != null
                            ? inventory.requireWarehouse(document.getTargetWarehouseId()).getName()
                            : null;
                    eventPublisher.publishEvent(new WarehouseLotLifecycleEvent(
                            type.name(), warehouseName, targetName, actor, null, lotCodes));
                }
            }
        }
        return view(saved);
    }

    private void validateInboundQuantities(WarehouseDocument receipt, Map<String, LotSummary> lotData,
            Shipment shipment) {
        boolean planned = shipment != null && shipment.getPlannedQuantityKg() != null;
        if (planned && inboundAccountedQuantity(receipt).add(shipment.getReceivedQuantityKg())
                .compareTo(shipment.getPlannedQuantityKg()) > 0)
            throw new ConflictException("Số lượng nhập (kể cả hàng hỏng) vượt phần còn lại của chuyến.");

        Map<String, BigDecimal> quantityByLot = new HashMap<>();
        for (var line : receipt.getLines()) {
            BigDecimal lineAccounted =
                    line.getQuantityKg()
                            .add(line.getDamagedKg() == null ? BigDecimal.ZERO : line.getDamagedKg());
            quantityByLot.merge(line.getLotId(), lineAccounted, BigDecimal::add);
        }
        for (var entry : quantityByLot.entrySet()) {
            LotSummary lot = lotData.get(entry.getKey());
            BigDecimal alreadyReceived = movements.totalReceived(lot.id());
            if (alreadyReceived == null) alreadyReceived = BigDecimal.ZERO;
            BigDecimal alreadyDamaged = documents.totalConfirmedDamagedKg(lot.id());
            if (alreadyDamaged == null) alreadyDamaged = BigDecimal.ZERO;
            BigDecimal remaining = initialKg(lot).subtract(alreadyReceived.add(alreadyDamaged));
            if (entry.getValue().compareTo(remaining) > 0)
                throw new ConflictException("Total receipts exceed the Farmer lot initial quantity");
            if (!planned) {
                var outstanding = shipments.outstandingPlannedKg(lot.lotCode());
                if (outstanding != null && entry.getValue().compareTo(remaining.subtract(outstanding)) > 0)
                    throw new ConflictException("Hàng đã được phân chuyến. Hãy chọn đúng mã chuyến nhập kho.");
            }
        }
    }

    private BigDecimal inboundAccountedQuantity(WarehouseDocument receipt) {
        return receipt.getLines().stream()
                .map(
                        l ->
                                l.getQuantityKg()
                                        .add(l.getDamagedKg() == null ? BigDecimal.ZERO : l.getDamagedKg()))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private void completeInboundShipments(WarehouseDocument receipt, Warehouse warehouse, List<String> lotCodes) {
        for (String lotCode : lotCodes.stream().sorted().toList()) {
            Shipment shipment = receipt.getHandoverShipment();
            if (shipment == null) {
                var candidates = shipments.inboundCodes(lotCode, warehouse.getId(), warehouse.getName());
                if (candidates.size() != 1) continue;
                shipment = shipments.findByCodeForUpdate(candidates.getFirst()).orElse(null);
                if (shipment == null || shipment.getPlannedQuantityKg() != null || !canReceiveShipment(shipment)) continue;
                requireInboundMatch(shipment, lotCode, warehouse);
                if (receipt.getLines().stream().map(WarehouseDocumentLine::getLotId).distinct().count() == 1)
                    receipt.setHandoverShipment(shipment);
            }
            distributorShipments.recordWarehouseReceipt(shipment, warehouse.getName(),
                    "Kho đã nhập đủ lô " + lotCode + " theo phiếu " + receipt.getId() + ".");
        }
    }

    private void requireInboundMatch(Shipment shipment, String lotCode, Warehouse warehouse) {
        if (!canReceiveShipment(shipment) || !isShipmentDestination(shipment, warehouse)
                || lotCode == null || !lotCode.equalsIgnoreCase(shipment.getLotCode()))
            throw new ConflictException("Chuyến phải đang giao đúng lô đến kho tiếp nhận.");
    }

    private boolean canReceiveShipment(Shipment shipment) {
        return (shipment.getOrderCodes() == null || shipment.getOrderCodes().isBlank())
                && ("IN_TRANSIT".equals(shipment.getStatus()) || "DELIVERED".equals(shipment.getStatus()))
                && shipment.getDestination() != null
                && !documents.existsByHandoverShipmentIdAndTypeAndStatusNot(shipment.getId(), Type.TRANSFER, Status.CANCELLED)
                && !documents.existsByHandoverShipmentIdAndTypeAndStatusNot(shipment.getId(), Type.OUTBOUND, Status.CANCELLED);
    }

    private void validateOutbound(WarehouseDocument document, Map<String, LotSummary> lotData) {
        Map<String, BigDecimal> actual = new HashMap<>();
        for (var line : document.getLines())
            actual.merge(
                    key(line.getLocationId(), line.getLotId()),
                    line.getQuantityKg(),
                    BigDecimal::add);

        if (document.getReservationId() != null) {
            var reservation =
                    reservationService.requireActive(
                            document.getWarehouseId(), document.getReservationId());
            Map<UUID, BalanceView> eligible = new HashMap<>();
            for (var b : inventory.nonZeroViews(document.getWarehouseId(), reservation.getId()))
                if (b.availableKg().signum() > 0
                        && WarehouseExpiryPolicy.usableOn(b.expiryDate(), InventoryService.today()))
                    eligible.put(b.id(), b);
            var balanceIds =
                    reservation.getLines().stream()
                            .map(StockReservation.Allocation::getBalanceId)
                            .distinct()
                            .toList();
            var balanceMap = inventory.balancesById(document.getWarehouseId(), balanceIds);
            Map<String, BigDecimal> expected = new HashMap<>();
            for (var allocation : reservation.getLines()) {
                var b = balanceMap.get(allocation.getBalanceId());
                if (b == null) {
                    throw new ResourceNotFoundException("Stock balance not found");
                }
                if (allocation.remainingKg().signum() > 0 && eligible.containsKey(b.getId())) {
                    expected.merge(
                            key(b.getLocationId(), b.getLotId()),
                            allocation.remainingKg(),
                            BigDecimal::add);
                }
            }
            if (expected.keySet().equals(actual.keySet())
                    && actual.entrySet().stream()
                            .allMatch(e -> expected.get(e.getKey()).compareTo(e.getValue()) == 0)) {
                return;
            }
            boolean matchesValidLines =
                    !actual.isEmpty()
                            && actual.entrySet().stream()
                                    .allMatch(
                                            e ->
                                                    expected.containsKey(e.getKey())
                                                            && expected.get(e.getKey())
                                                                            .compareTo(e.getValue())
                                                                    >= 0);
            if (matchesValidLines) {
                return;
            }
            throw new ConflictException(
                    "Outbound lines must match the active reservation or its reconciled eligible"
                            + " lines");
        } else {
            if (matchesFefoAllocation(document, lotData, actual)) {
                return;
            }
            throw new ConflictException(
                    "Outbound lines must match the current FEFO allocation or the initial draft"
                            + " allocation");
        }
    }

    private boolean matchesFefoAllocation(
            WarehouseDocument document,
            Map<String, LotSummary> lotData,
            Map<String, BigDecimal> actual) {
        var nonZeroStock = inventory.nonZeroViews(document.getWarehouseId(), null);
        if (matchesFefo(nonZeroStock, document.getLines(), lotData, actual, null)) {
            return true;
        }
        if (document.getCreatedAt() != null
                && matchesFefo(
                        nonZeroStock,
                        document.getLines(),
                        lotData,
                        actual,
                        document.getCreatedAt())) {
            var currentStockMap = new HashMap<String, BigDecimal>();
            for (var b : nonZeroStock) {
                currentStockMap.put(key(b.locationId(), b.lotId()), b.availableKg());
            }
            return actual.entrySet().stream()
                    .allMatch(
                            e ->
                                    currentStockMap
                                                    .getOrDefault(e.getKey(), BigDecimal.ZERO)
                                                    .compareTo(e.getValue())
                                            >= 0);
        }
        return false;
    }

    private boolean matchesFefo(
            List<BalanceView> nonZeroStock,
            List<WarehouseDocumentLine> lines,
            Map<String, LotSummary> lotData,
            Map<String, BigDecimal> actual,
            Instant asOf) {
        Map<String, BigDecimal> byProduct = new HashMap<>();
        for (var line : lines) {
            var lot = lotData.get(line.getLotId());
            if (lot == null) return false;
            byProduct.merge(lot.productId(), line.getQuantityKg(), BigDecimal::add);
        }
        var stock =
                asOf == null
                        ? nonZeroStock
                        : nonZeroStock.stream()
                                .filter(
                                        b ->
                                                b.receivedAt() != null
                                                        && !b.receivedAt().isAfter(asOf))
                                .toList();
        // Ki?m tra t?ng d?ng th?c xu?t ph?i thu?c k? c?n ?? t?n kh? d?ng v? ch?a b? gi? ch?t l??ng.
        var usableByKey = new HashMap<String, BigDecimal>();
        for (var b : stock) {
            if (!b.held()
                    && b.availableKg().signum() > 0
                    && WarehouseExpiryPolicy.usableOn(b.expiryDate(), InventoryService.today())) {
                usableByKey.merge(key(b.locationId(), b.lotId()), b.availableKg(), BigDecimal::add);
            }
        }
        for (var entry : actual.entrySet()) {
            if (usableByKey.getOrDefault(entry.getKey(), BigDecimal.ZERO).compareTo(entry.getValue()) < 0) {
                return false;
            }
        }
        // So s?nh theo (productId, expiryDate) ?? th? kho ???c ph?p l?y l? c?ng ng?y h?n ? k? g?n h?n.
        Map<String, BigDecimal> expectedByExpiry = new HashMap<>();
        try {
            for (var product : byProduct.entrySet()) {
                for (var allocation :
                        fefo.allocate(
                                stock,
                                product.getKey(),
                                product.getValue(),
                                InventoryService.today())) {
                    expectedByExpiry.merge(
                            product.getKey() + "|" + allocation.expiryDate(),
                            allocation.quantityKg(),
                            BigDecimal::add);
                }
            }
        } catch (ConflictException insufficient) {
            return false;
        }
        Map<String, BigDecimal> actualByExpiry = new HashMap<>();
        for (var line : lines) {
            var lot = lotData.get(line.getLotId());
            if (lot == null) return false;
            actualByExpiry.merge(
                    lot.productId() + "|" + lot.expiryDate(),
                    line.getQuantityKg(),
                    BigDecimal::add);
        }
        return expectedByExpiry.keySet().equals(actualByExpiry.keySet())
                && actualByExpiry.entrySet().stream()
                        .allMatch(
                                e -> expectedByExpiry.get(e.getKey()).compareTo(e.getValue()) == 0);
    }

    @Transactional
    public DocumentView cancel(UUID warehouseId, UUID id) {
        inventory.lock(warehouseId, null);
        var document =
                documents
                        .findScopedForUpdate(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (!warehouseId.equals(document.getWarehouseId()))
            throw new ConflictException("Only the source warehouse can cancel this document");
        if (document.getStatus() != Status.DRAFT && document.getStatus() != Status.CANCELLED)
            throw new ConflictException(
                    "Confirmed documents cannot be cancelled; use an audited correction");
        document.setStatus(Status.CANCELLED);
        return view(documents.saveAndFlush(document));
    }

    @Transactional
    public DocumentView receiveTransfer(
            UUID targetWarehouseId, UUID id, TransferReceiveInput input, String actor) {
        var scope =
                documents
                        .findLockScopeByIdAndWarehouseId(id, targetWarehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Transfer not found"));
        inventory.lock(scope.getWarehouseId(), scope.getTargetWarehouseId());
        var document =
                documents
                        .findScopedForUpdate(id, targetWarehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Transfer not found"));
        if (document.getType() != Type.TRANSFER
                || !targetWarehouseId.equals(document.getTargetWarehouseId())
                || targetWarehouseId.equals(document.getWarehouseId()))
            throw new ConflictException("Only the destination warehouse can receive this transfer");
        if (document.getStatus() != Status.IN_TRANSIT && document.getStatus() != Status.RECEIVED)
            throw new ConflictException("Transfer has not been dispatched");
        Map<UUID, BigDecimal> received = new HashMap<>();
        Map<UUID, UUID> requestedTargetLocations = new HashMap<>();
        for (var line : input.lines()) {
            if (received.put(line.lineId(), line.receivedKg()) != null)
                throw new IllegalArgumentException("Duplicate receipt line");
            if (line.targetLocationId() != null) {
                requestedTargetLocations.put(line.lineId(), line.targetLocationId());
            }
        }
        var ids =
                document.getLines().stream()
                        .map(WarehouseDocumentLine::getId)
                        .collect(java.util.stream.Collectors.toSet());
        if (!ids.equals(received.keySet()))
            throw new IllegalArgumentException("Receipt must describe every transfer line");
        Map<UUID, BigDecimal> deltas = new HashMap<>();
        Map<UUID, UUID> resolvedLocations = new HashMap<>();
        Map<UUID, BigDecimal> capacity = new HashMap<>();
        boolean complete = true;
        for (var line : document.getLines()) {
            BigDecimal value = received.get(line.getId());
            if (value.compareTo(line.getReceivedQuantityKg()) < 0
                    || value.compareTo(line.getQuantityKg()) > 0)
                throw new ConflictException(
                        "Cumulative receipt cannot decrease or exceed dispatched quantity");
            BigDecimal delta = value.subtract(line.getReceivedQuantityKg());
            deltas.put(line.getId(), delta);
            UUID requestedTargetLocation = requestedTargetLocations.get(line.getId());
            UUID destLocationId =
                    requestedTargetLocation != null
                            ? requestedTargetLocation
                            : line.getTargetLocationId();
            if (destLocationId == null) {
                throw new IllegalArgumentException(
                        "Vui lòng chọn vị trí kệ tiếp nhận tại kho đích");
            }
            resolvedLocations.put(line.getId(), destLocationId);
            if (delta.signum() > 0) {
                inventory.location(targetWarehouseId, destLocationId, true);
                capacity.merge(destLocationId, delta, BigDecimal::add);
            }
            complete &= value.compareTo(line.getQuantityKg()) == 0;
        }
        if (deltas.values().stream().allMatch(q -> q.signum() == 0)) {
            if (document.getReceivedAt() == null)
                throw new IllegalArgumentException("Receive at least one positive quantity");
            return view(document);
        }
        if (!complete && (input.note() == null || input.note().isBlank()))
            throw new IllegalArgumentException(
                    "Partial receipts require a discrepancy or pending-delivery note");
        for (var entry : capacity.entrySet())
            inventory.checkCapacity(targetWarehouseId, entry.getKey(), entry.getValue());
        for (var line : document.getLines()) {
            BigDecimal delta = deltas.get(line.getId());
            if (delta.signum() == 0) continue;
            UUID destLocationId = resolvedLocations.get(line.getId());
            if (line.getTargetLocationId() == null
                    || !line.getTargetLocationId().equals(destLocationId)) {
                line.setTargetLocationId(destLocationId);
            }
            var source =
                    inventory
                            .find(document.getWarehouseId(), line.getLocationId(), line.getLotId())
                            .orElseThrow(
                                    () ->
                                            new ConflictException(
                                                    "Dispatched lot snapshot is missing"));
            var snapshot = lotSnapshot(source);
            boolean quarantine =
                    source.isHeld()
                            || WarehouseExpiryPolicy.expired(
                                    source.getExpiryDate(), InventoryService.today());
            try {
                var current = lots.get(line.getLotId());
                quarantine |=
                        !"APPROVED".equals(current.status())
                                || !current.expiryDate().equals(snapshot.expiryDate())
                                || !current.productId().equals(snapshot.productId());
            } catch (ResourceNotFoundException | WarehouseIntegrationException unavailable) {
                quarantine = true;
            }
            var balance =
                    inventory.change(
                            targetWarehouseId,
                            destLocationId,
                            snapshot,
                            delta,
                            id,
                            "TRANSFER_IN",
                            actor,
                            null);
            if (quarantine) {
                balance.setHeld(true);
                balances.saveAndFlush(balance);
                var inspection = new QualityInspection();
                inspection.setWarehouseId(targetWarehouseId);
                inspection.setBalanceId(balance.getId());
                inspection.setHeld(true);
                inspection.setNote(
                        "Transfer receipt requires quality review; source lot is held, expired or"
                                + " changed");
                inspection.setActor(actor);
                inspections.save(inspection);
            }
            line.setReceivedQuantityKg(received.get(line.getId()));
        }
        document.setReceivedAt(Instant.now());
        document.setReceivedBy(actor);
        document.setReceivingNote(input.note());
        if (complete) document.setStatus(Status.RECEIVED);
        var saved = documents.saveAndFlush(document);
        farmerInventory.syncHarvestLotsFromWarehouse(
                saved.getLines().stream().map(WarehouseDocumentLine::getLotId).toList());
        if (complete && document.getHandoverShipment() != null) {
            String warehouseName = inventory.requireWarehouse(targetWarehouseId).getName();
            Shipment shipment = requireShipment(document.getHandoverShipment().getShipmentCode());
            requireTransferDestination(shipment, targetWarehouseId);
            distributorShipments.recordWarehouseReceipt(shipment, warehouseName,
                    "Kho " + warehouseName + " đã nhận đủ hàng chuyển kho.");
        }
        return view(saved);
    }

    @Transactional
    public DocumentView handover(UUID warehouseId, UUID id, HandoverInput input, String actor) {
        inventory.lock(warehouseId, null);
        var document =
                documents
                        .findScopedForUpdate(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (!warehouseId.equals(document.getWarehouseId()))
            throw new ConflictException("Only the source warehouse can record handover");
        if (document.getType() != Type.OUTBOUND && document.getType() != Type.TRANSFER)
            throw new ConflictException("Only outbound and transfer documents can be handed over");
        if (document.getHandoverReference() != null) {
            if (!input.reference().trim().equals(document.getHandoverReference()))
                throw new ConflictException("Handover already recorded with another reference");
            String code = input.shipmentCode() == null ? "" : input.shipmentCode().trim();
            if (code.isEmpty()) return view(document);
            if (document.getHandoverShipment() != null) {
                if (code.equalsIgnoreCase(document.getHandoverShipment().getShipmentCode()))
                    return view(document);
                throw new ConflictException("Phiếu đã bàn giao với thông tin chuyến khác.");
            }
            boolean attachable = (document.getType() == Type.OUTBOUND && document.getStatus() == Status.HANDED_OVER)
                    || (document.getType() == Type.TRANSFER && document.getStatus() == Status.IN_TRANSIT);
            if (!attachable)
                throw new ConflictException("Chỉ bổ sung chuyến cho phiếu xuất đã bàn giao hoặc phiếu đang chuyển kho.");
            document.setHandoverShipment(shipmentForHandover(document, code));
            linkShipmentItemsToOutboundLines(document);
            var saved = documents.saveAndFlush(document);
            publishHandover(saved, actor);
            return view(saved);
        }
        if (document.getType() == Type.TRANSFER) {
            if (document.getStatus() != Status.IN_TRANSIT) {
                throw new ConflictException(
                        "Chỉ phiếu chuyển kho liên kho đang vận chuyển mới được ghi nhận bàn giao.");
            }
        } else if (document.getStatus() != Status.CONFIRMED) {
            throw new ConflictException("Confirm document before handover");
        }
        Shipment shipment = shipmentForHandover(document, input.shipmentCode());
        if (shipment != null) document.setHandoverShipment(shipment);
        linkShipmentItemsToOutboundLines(document);
        document.setHandoverReference(input.reference().trim());
        document.setHandoverBy(actor);
        document.setHandedOverAt(Instant.now());
        if (document.getStatus() == Status.CONFIRMED) {
            document.setStatus(Status.HANDED_OVER);
        }
        var saved = documents.saveAndFlush(document);
        publishHandover(saved, actor);
        return view(saved);
    }

    @Transactional
    public DocumentView quickOutboundHandover(
            UUID warehouseId, QuickOutboundHandoverInput input, String actor) {
        var reservation = reservationService.getView(warehouseId, input.reservationId());
        List<LineInput> lines = reservation.lines().stream()
                .map(line -> {
                    BigDecimal dispatched = line.dispatchedKg() == null ? BigDecimal.ZERO : line.dispatchedKg();
                    BigDecimal remaining = line.quantityKg().subtract(dispatched);
                    return new LineInput(line.lotId(), line.locationId(), null, remaining);
                })
                .filter(line -> line.quantityKg().signum() > 0)
                .toList();
        if (lines.isEmpty()) {
            throw new ConflictException("Giữ hàng không còn số lượng chờ xuất.");
        }
        String orderCode = reservation.orderCode() != null && !reservation.orderCode().isBlank()
                ? reservation.orderCode().trim()
                : String.valueOf(reservation.orderId());
        String note = input.note() != null && !input.note().isBlank()
                ? input.note().trim()
                : "Xuất nhanh & bàn giao cho đơn #" + orderCode;
        String reference = input.reference() != null && !input.reference().isBlank()
                ? input.reference().trim()
                : "BB-" + orderCode;
        var drafted = create(
                warehouseId,
                Type.OUTBOUND,
                new DocumentInput(null, input.reservationId(), note, lines),
                actor);
        confirm(warehouseId, drafted.id(), actor);
        return handover(warehouseId, drafted.id(), new HandoverInput(reference, input.shipmentCode()), actor);
    }

    @Transactional
    public DocumentView quickOutboundPack(
            UUID warehouseId, QuickOutboundHandoverInput input, String actor) {
        var reservation = reservationService.getView(warehouseId, input.reservationId());
        if (!"ACTIVE".equals(reservation.status())) {
            throw new ConflictException(
                    "Đơn chưa ở trạng thái đang chuẩn bị hàng (hiện tại: " + reservation.status() + ").");
        }
        var lines = reservation.lines().stream()
                .map(line -> {
                    BigDecimal dispatched = line.dispatchedKg() == null ? BigDecimal.ZERO : line.dispatchedKg();
                    BigDecimal remaining = line.quantityKg().subtract(dispatched);
                    return new LineInput(line.lotId(), line.locationId(), null, remaining);
                })
                .filter(line -> line.quantityKg().signum() > 0)
                .toList();
        if (lines.isEmpty()) {
            throw new ConflictException("Không còn số lượng chờ đóng hàng cho đơn này.");
        }
        String orderCode = reservation.orderCode() != null && !reservation.orderCode().isBlank()
                ? reservation.orderCode().trim()
                : String.valueOf(reservation.orderId());
        String note = input.note() != null && !input.note().isBlank()
                ? input.note().trim()
                : "Đang đóng hàng cho đơn #" + orderCode;
        var drafted = create(
                warehouseId,
                Type.OUTBOUND,
                new DocumentInput(null, input.reservationId(), note, lines),
                actor);
        return confirm(warehouseId, drafted.id(), actor);
    }

    private void publishHandover(WarehouseDocument saved, String actor) {
        if ((eventPublisher != null || saved.getHandoverShipment() != null) && !saved.getLines().isEmpty()) {
            String warehouseName = inventory.requireWarehouse(saved.getWarehouseId()).getName();
            List<String> lotCodes = saved.getLines().stream()
                    .map(line -> lots.get(line.getLotId()).lotCode())
                    .filter(code -> code != null && !code.isBlank())
                    .distinct()
                    .toList();
            String shipmentCode = saved.getHandoverShipment() == null ? null
                    : saved.getHandoverShipment().getShipmentCode();
            if (saved.getHandoverShipment() != null) {
                distributorShipments.recordWarehouseHandover(
                        saved.getHandoverShipment(), warehouseName, saved.getHandoverReference(), lotCodes);
            }
            if (customerOrderSync != null
                    && saved.getType() == Type.OUTBOUND
                    && saved.getReservationId() != null) {
                customerOrderSync.onWarehouseOutboundHandedOver(
                        saved.getWarehouseId(),
                        warehouseName,
                        saved.getReservationId(),
                        saved.getHandoverReference(),
                        shipmentCode,
                        lotCodes,
                        actor);
            }
            if (eventPublisher != null && !lotCodes.isEmpty()) {
                eventPublisher.publishEvent(new WarehouseLotLifecycleEvent(
                        "HANDOVER", warehouseName, null, actor, saved.getHandoverReference(), lotCodes, shipmentCode));
            }
        }
    }

    private Shipment shipmentForHandover(WarehouseDocument document, String requestedCode) {
        String code = requestedCode == null ? "" : requestedCode.trim();
        if (document.getType() == Type.TRANSFER) {
            if (code.isEmpty()) return null;
            if (!Boolean.TRUE.equals(document.getInTransit()))
                throw new ConflictException("Phiếu chuyển kho chưa có vận chuyển.");
            var linked = document.getHandoverShipment();
            if (linked != null && !code.equalsIgnoreCase(linked.getShipmentCode()))
                throw new ConflictException("Phiếu đã gắn chuyến khác.");
            if (linked != null) return linked;
            Shipment shipment = requireShipment(code);
            if ((shipment.getOrderCodes() != null && !shipment.getOrderCodes().isBlank())
                    || "RECEIVED".equals(shipment.getStatus())
                    || documents.existsByHandoverShipmentIdAndTypeAndStatusNot(shipment.getId(), Type.TRANSFER, Status.CANCELLED))
                throw new ConflictException("Chuyến này không còn khả dụng để chuyển kho.");
            requireTransferDestination(shipment, document.getTargetWarehouseId());
            return shipment;
        }
        Order order = null;
        if (document.getReservationId() != null) {
            Long orderId = reservationService.get(document.getWarehouseId(), document.getReservationId()).getOrderId();
            order = orders.findById(orderId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn của phiếu xuất."));
            if (code.isEmpty()) {
                List<Shipment> active = shipments.findActiveShipmentsForOrderCode(order.getOrderCode());
                if (active != null && !active.isEmpty()) {
                    List<Shipment> matchedOrigin = active.stream()
                            .filter(s -> s.getOriginWarehouseId() == null
                                    || document.getWarehouseId().equals(s.getOriginWarehouseId()))
                            .toList();
                    if (matchedOrigin.size() == 1) {
                        code = matchedOrigin.getFirst().getShipmentCode();
                    }
                }
                if (code.isEmpty() && order.getShipmentCode() != null && !order.getShipmentCode().isBlank()) {
                    String candidate = order.getShipmentCode().trim();
                    Shipment candidateShipment = shipments.findByShipmentCodeIgnoreCase(candidate).orElse(null);
                    if (candidateShipment == null
                            || candidateShipment.getOriginWarehouseId() == null
                            || document.getWarehouseId().equals(candidateShipment.getOriginWarehouseId())) {
                        code = candidate;
                    }
                }
            }
        }
        if (code.isEmpty()) return null;
        Shipment shipment = requireShipment(code);
        if (order != null && !shipmentContainsOrder(shipment, order))
            throw new ConflictException("Đơn của phiếu xuất chưa được gán vào chuyến này.");
        return shipment;
    }

    private Shipment requireShipment(String code) {
        Shipment shipment = shipments.findByCodeForUpdate(code)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy mã chuyến giao."));
        if ("CANCELLED".equalsIgnoreCase(shipment.getStatus()))
            throw new ConflictException("Chuyến giao đã bị hủy, không thể bàn giao.");
        return shipment;
    }

    /**
     * New shipment-item flows may only leave the warehouse through their
     * reserved outbound lines.  This method intentionally does nothing for a
     * legacy shipment without ShipmentItem rows; historical documents remain
     * readable while new allocations get an auditable document-line reference.
     */
    private void linkShipmentItemsToOutboundLines(WarehouseDocument document) {
        if (document.getType() != Type.OUTBOUND || document.getHandoverShipment() == null) return;
        List<ShipmentItem> items = shipmentItems.findByShipmentIdOrderByIdAsc(document.getHandoverShipment().getId());
        if (items.isEmpty()) return;
        if (document.getReservationId() == null)
            throw new ConflictException("Chuyến theo dòng hàng phải dùng reservation xuất kho.");
        var reservation = reservationService.get(document.getWarehouseId(), document.getReservationId());

        // fix(PR-75): A shipment may carry items from multiple warehouses and multiple orders.
        // Only link items that belong to THIS document's warehouse AND THIS document's order.
        // Items belonging to other warehouses or other orders are simply skipped here;
        // they will be linked when the respective outbound document is handed over.
        List<ShipmentItem> relevantItems = items.stream()
                .filter(item -> item.getSourceWarehouse() != null
                        && document.getWarehouseId().equals(item.getSourceWarehouse().getId()))
                .filter(item -> item.getOrderItem() != null
                        && item.getOrderItem().getOrder() != null
                        && reservation.getOrderId().equals(item.getOrderItem().getOrder().getId()))
                .toList();

        // No items belong to this warehouse+order combination: nothing to link (legacy path).
        if (relevantItems.isEmpty()) return;

        Map<String, WarehouseDocumentLine> linesByLot = new HashMap<>();
        for (WarehouseDocumentLine line : document.getLines()) {
            String lotCode = lots.get(line.getLotId()).lotCode();
            if (lotCode == null || lotCode.isBlank())
                throw new ConflictException("Dòng phiếu xuất không có mã lô hợp lệ.");
            if (linesByLot.putIfAbsent(lotCode.trim().toUpperCase(Locale.ROOT), line) != null)
                throw new ConflictException("Mỗi lô của chuyến theo dòng hàng phải có một dòng xuất kho riêng.");
        }
        for (ShipmentItem item : relevantItems) {
            String key = item.getLotCode() == null ? "" : item.getLotCode().trim().toUpperCase(Locale.ROOT);
            WarehouseDocumentLine line = linesByLot.remove(key);
            if (line == null)
                throw new ConflictException("Chứng từ xuất thiếu lô " + item.getLotCode() + " của ShipmentItem " + item.getId());
            var lot = lots.get(line.getLotId());
            if (!sameProduct(item, lot.productId()))
                throw new ConflictException("Lô " + lot.lotCode() + " không thuộc sản phẩm của OrderItem.");
            if (line.getQuantityKg().compareTo(item.getPlannedQuantity()) != 0)
                throw new ConflictException("Số lượng dòng xuất phải khớp chính xác số đã phân bổ cho ShipmentItem " + item.getId());
            line.setShipmentItem(item);
            item.setItemStatus(ShipmentItemStatus.READY_FOR_PICKUP);
        }
        if (!linesByLot.isEmpty())
            throw new ConflictException("Phiếu xuất có lô không thuộc ShipmentItem của chuyến.");
    }

    private boolean sameProduct(ShipmentItem item, String lotProductId) {
        if (item == null) return false;
        if (sameProduct(item.getProductId(), lotProductId)) return true;
        if (lotProductId == null || lotProductId.isBlank() || item.getOrderItem() == null) return false;
        String lot = lotProductId.trim();
        if (lot.regionMatches(true, 0, "SKU:", 0, 4)) return false;
        OrderItem oi = item.getOrderItem();
        if (oi.getLegacyStockName() != null && lot.equalsIgnoreCase(oi.getLegacyStockName().trim())) {
            return true;
        }
        return oi.getName() != null && lot.equalsIgnoreCase(oi.getName().trim());
    }

    private boolean sameProduct(String itemProductId, String lotProductId) {
        if (itemProductId == null || itemProductId.isBlank() || lotProductId == null || lotProductId.isBlank()) return false;
        String item = itemProductId.trim();
        String lot = lotProductId.trim();
        if (lot.regionMatches(true, 0, "SKU:", 0, 4)) lot = lot.substring(4);
        return item.equalsIgnoreCase(lot);
    }

    private void requireTransferDestination(Shipment shipment, UUID targetWarehouseId) {
        if (shipment.getPlannedQuantityKg() != null)
            throw new ConflictException("Chuyến nhập từ nông trại không thể dùng cho phiếu chuyển kho.");
        if (!isShipmentDestination(shipment, inventory.requireWarehouse(targetWarehouseId)))
            throw new ConflictException("Điểm đến của chuyến phải khớp kho nhận trên phiếu.");
    }

    private boolean isShipmentDestination(Shipment shipment, Warehouse warehouse) {
        if (shipment.getDestinationWarehouseId() != null)
            return shipment.getDestinationWarehouseId().equals(warehouse.getId());
        return shipment.getDestination() != null
                && warehouse.getName().equalsIgnoreCase(shipment.getDestination().trim());
    }

    private boolean shipmentContainsOrder(Shipment shipment, Order order) {
        if (order.getShipmentCode() != null && !order.getShipmentCode().isBlank()
                && shipment.getShipmentCode().equalsIgnoreCase(order.getShipmentCode()))
            return true;
        return shipment.getOrderCodes() != null && Arrays.stream(shipment.getOrderCodes().split(","))
                .map(String::trim).anyMatch(order.getOrderCode()::equalsIgnoreCase);
    }

    @Transactional(readOnly = true)
    public List<DocumentView> list(UUID warehouseId, int page) {
        inventory.requireWarehouse(warehouseId);
        return documents
                .findVisibleDocuments(warehouseId, Type.TRANSFER, PageRequest.of(page, 100))
                .stream()
                .map(this::view)
                .toList();
    }

    @Transactional(readOnly = true)
    public DocumentView get(UUID warehouseId, UUID id) {
        return view(
                documents
                        .findVisible(id, warehouseId, Type.TRANSFER)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found")));
    }

    private boolean isAdminActor() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getAuthorities() == null) {
            return false;
        }
        return auth.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
    }

    private static String key(UUID locationId, String lotId) {
        return locationId + ":" + lotId;
    }

    private void requireEligible(LotSummary lot) {
        if (!"APPROVED".equals(lot.status())
                || WarehouseExpiryPolicy.expired(lot.expiryDate(), InventoryService.today()))
            throw new ConflictException("Lot must be approved and unexpired");
        initialKg(lot);
    }

    private LotSummary countLot(UUID warehouseId, UUID locationId, String lotId) {
        String canonicalId = Long.toString(Long.parseLong(lotId));
        return inventory
                .find(warehouseId, locationId, canonicalId)
                .map(this::lotSnapshot)
                .orElseGet(() -> lots.get(canonicalId));
    }

    private LotSummary lotSnapshot(StockBalance balance) {
        return new LotSummary(
                balance.getLotId(),
                balance.getProductId(),
                balance.getLotCode(),
                balance.getExpiryDate(),
                balance.getQuantityKg(),
                "KG",
                "STOCK_SNAPSHOT");
    }

    private BigDecimal initialKg(LotSummary lot) {
        return switch (lot.unit().toUpperCase(Locale.ROOT)) {
            case "KG" -> lot.initialQuantity();
            case "T", "TON", "TONNE" -> lot.initialQuantity().multiply(new BigDecimal("1000"));
            case "G" -> lot.initialQuantity().divide(new BigDecimal("1000"), 6, RoundingMode.HALF_UP);
            default ->
                    throw new WarehouseIntegrationException(
                            "Lot unit needs an agreed weight conversion to KG: " + lot.unit());
        };
    }

    @Transactional(readOnly = true)
    public List<DocumentView> listInbound(UUID warehouseId, int page) {
        inventory.requireWarehouse(warehouseId);
        return documents
                .findByWarehouseIdAndTypeOrderByCreatedAtDesc(
                        warehouseId, Type.INBOUND, PageRequest.of(page, 100))
                .stream()
                .map(this::view)
                .toList();
    }

    @Transactional(readOnly = true)
    public DocumentView getInbound(UUID warehouseId, UUID id) {
        var result = get(warehouseId, id);
        if (result.type() != Type.INBOUND)
            throw new ResourceNotFoundException("Inbound receipt not found");
        return result;
    }

    @Transactional
    public DocumentView updateInboundDraft(UUID warehouseId, UUID id, DocumentInput input) {
        var initial =
                documents
                        .findLockScopeByIdAndWarehouseId(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (initial.getType() != Type.INBOUND)
            throw new ResourceNotFoundException("Inbound receipt not found");
        return updateDraft(warehouseId, id, input);
    }

    @Transactional
    public DocumentView confirmInbound(UUID warehouseId, UUID id, String actor) {
        var initial =
                documents
                        .findLockScopeByIdAndWarehouseId(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (initial.getType() != Type.INBOUND)
            throw new ResourceNotFoundException("Inbound receipt not found");
        return confirm(warehouseId, id, actor);
    }

    @Transactional
    public DocumentView cancelInbound(UUID warehouseId, UUID id) {
        var initial =
                documents
                        .findLockScopeByIdAndWarehouseId(id, warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Document not found"));
        if (initial.getType() != Type.INBOUND)
            throw new ResourceNotFoundException("Inbound receipt not found");
        return cancel(warehouseId, id);
    }

    public DocumentView view(WarehouseDocument d) {
        Map<String, LotSummary> lotMeta = Map.of();
        if (lots != null && d.getLines() != null && !d.getLines().isEmpty()) {
            List<String> lotIds =
                    d.getLines().stream()
                            .map(WarehouseDocumentLine::getLotId)
                            .filter(id -> id != null && !id.isBlank())
                            .distinct()
                            .toList();
            if (!lotIds.isEmpty()) {
                try {
                    Map<String, LotSummary> fetched = lots.getMany(lotIds);
                    if (fetched != null) {
                        lotMeta = fetched;
                    }
                } catch (RuntimeException ignored) {
                    // Best-effort enrichment for display
                }
            }
        }
        Map<String, LotSummary> resolvedLots = lotMeta;
        return new DocumentView(
                d.getId(),
                d.getWarehouseId(),
                d.getTargetWarehouseId(),
                d.getType(),
                d.getStatus(),
                d.getReservationId(),
                d.getNote(),
                d.getHandoverReference(),
                d.getCreatedBy(),
                d.getConfirmedBy(),
                d.getCreatedAt(),
                d.getConfirmedAt(),
                d.getLines().stream()
                        .map(
                                l -> {
                                    LotSummary meta = resolvedLots.get(l.getLotId());
                                    return new LineView(
                                            l.getId(),
                                            l.getLotId(),
                                            l.getLocationId(),
                                            l.getTargetLocationId(),
                                            l.getQuantityKg(),
                                            l.getExpectedKg(),
                                            l.getReceivedQuantityKg(),
                                            l.getDamagedKg() == null ? BigDecimal.ZERO : l.getDamagedKg(),
                                            l.getDefectReason(),
                                            l.getDefectEvidenceUrl(),
                                            meta == null ? null : meta.lotCode(),
                                            meta == null ? null : meta.productName());
                                })
                        .toList(),
                d.getHandoverBy(),
                d.getHandedOverAt(),
                Boolean.TRUE.equals(d.getInTransit()),
                d.getReceivedBy(),
                d.getReceivedAt(),
                d.getReceivingNote(),
                d.getHandoverShipment() == null ? null : d.getHandoverShipment().getShipmentCode());
    }
}
