package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ColdChainIncidentService {
    private final ColdChainIncidentRepository incidents;
    private final ShipmentItemRepository shipmentItems;
    private final ShipmentRepository shipments;
    private final OrderRepository orders;
    private final CodReconciliationRepository codReconciliations;

    @Transactional
    public ColdChainIncident createFromReceiveLine(ShipmentItem item, String evidence, String issueNote) {
        if (item == null || item.getId() == null || item.getOrderItem() == null || item.getOrderItem().getOrder() == null) {
            return null;
        }
        return incidents.findByShipmentItemId(item.getId()).orElseGet(() -> {
            Order order = item.getOrderItem().getOrder();
            Long codId = item.getShipment() == null || item.getShipment().getId() == null
                    ? null
                    : codReconciliations.findByOrderIdAndShipmentId(order.getId(), item.getShipment().getId())
                            .map(CodReconciliation::getId)
                            .orElse(null);
            return incidents.save(ColdChainIncident.builder()
                    .incidentCode("INC-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT))
                    .shipmentItemId(item.getId())
                    .lotCode(item.getLotCode())
                    .orderItemId(item.getOrderItem().getId())
                    .orderId(order.getId())
                    .codReconciliationId(codId)
                    .incidentType(item.getItemStatus().name())
                    .status(ColdChainIncidentStatus.OPEN)
                    .evidence(evidence != null ? evidence : item.getProofPhotoUrl())
                    .issueNote(issueNote != null ? issueNote : item.getIssueNote())
                    .build());
        });
    }

    @Transactional(readOnly = true)
    public List<ColdChainIncident> list(String actorEmail, boolean isAdmin) {
        if (isAdmin) return incidents.findAll();
        List<Long> shipmentIds = shipments.findByDistributorEmailIgnoreCaseOrderByCreatedAtDesc(actorEmail)
                .stream().map(Shipment::getId).toList();
        if (shipmentIds.isEmpty()) return List.of();
        List<Long> itemIds = shipmentIds.stream()
                .flatMap(id -> shipmentItems.findByShipmentIdOrderByIdAsc(id).stream())
                .map(ShipmentItem::getId)
                .toList();
        return itemIds.isEmpty() ? List.of() : incidents.findByShipmentItemIdInOrderByCreatedAtDesc(itemIds);
    }

    @Transactional
    public ColdChainIncident review(Long id, ColdChainIncidentDecision decision, String note, String adminEmail, boolean isAdmin) {
        if (!isAdmin) throw new AccessDeniedException("Chỉ Admin/QA có quyền duyệt sự cố chuỗi lạnh.");
        ColdChainIncident incident = requireIncident(id);
        if (incident.getStatus() == ColdChainIncidentStatus.CLOSED) {
            throw new ConflictException("Sự cố đã đóng.");
        }
        incident.setDecision(decision);
        incident.setReviewedBy(adminEmail);
        incident.setReviewedAt(Instant.now());
        if (note != null && !note.isBlank()) incident.setIssueNote(note.trim());
        incident.setStatus(ColdChainIncidentStatus.DECISION_MADE);
        return incidents.save(incident);
    }

    @Transactional
    public ColdChainIncident createReturnShipment(Long id, String driverName, String vehicleNumber, String adminEmail, boolean isAdmin) {
        if (!isAdmin) throw new AccessDeniedException("Chỉ Admin có quyền tạo chuyến hoàn hàng.");
        ColdChainIncident incident = requireIncident(id);
        if (incident.getDecision() == null) {
            throw new ConflictException("Cần có quyết định xử lý trước khi tạo chuyến hoàn hàng.");
        }
        ShipmentItem sourceItem = shipmentItems.findById(incident.getShipmentItemId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ShipmentItem liên kết."));
        Shipment originShipment = sourceItem.getShipment();
        Shipment returnShipment = shipments.save(Shipment.builder()
                .shipmentCode("RET-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT))
                .distributorEmail(originShipment.getDistributorEmail())
                .orderCodes(originShipment.getOrderCodes())
                .driverName(driverName == null || driverName.isBlank() ? originShipment.getDriverName() : driverName.trim())
                .vehicleNumber(vehicleNumber == null || vehicleNumber.isBlank() ? originShipment.getVehicleNumber() : vehicleNumber.trim())
                .origin(originShipment.getDestination())
                .destination(originShipment.getOrigin())
                .productSummary("Hoàn hàng sự cố " + incident.getIncidentCode())
                .lotCode(sourceItem.getLotCode())
                .status("PREPARING")
                .build());
        incident.setReturnShipmentId(returnShipment.getId());
        incident.setStatus(ColdChainIncidentStatus.RETURN_SHIPMENT_CREATED);
        return incidents.save(incident);
    }

    @Transactional
    public ColdChainIncident adjustInventory(Long id, BigDecimal returnedQuantity, String adjustmentNote, boolean isAdmin) {
        if (!isAdmin) throw new AccessDeniedException("Chỉ Admin/Kho có quyền điều chỉnh tồn kho sự cố.");
        ColdChainIncident incident = requireIncident(id);
        ShipmentItem item = shipmentItems.findById(incident.getShipmentItemId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ShipmentItem liên kết."));
        if (returnedQuantity != null && returnedQuantity.signum() >= 0) {
            item.setReturnedQuantity(returnedQuantity);
            shipmentItems.save(item);
        }
        incident.setInventoryAdjustmentNote(adjustmentNote == null ? "Đã điều chỉnh tồn kho sau sự cố" : adjustmentNote.trim());
        incident.setStatus(ColdChainIncidentStatus.INVENTORY_ADJUSTED);
        return incidents.save(incident);
    }

    @Transactional
    public ColdChainIncident adjustCodAndRefund(Long id, long refundAmount, boolean isAdmin) {
        if (!isAdmin) throw new AccessDeniedException("Chỉ Admin có quyền điều chỉnh COD / hoàn tiền.");
        ColdChainIncident incident = requireIncident(id);
        long safeRefund = Math.max(0L, refundAmount);
        incident.setRefundAmount(safeRefund);
        if (incident.getCodReconciliationId() != null) {
            codReconciliations.findById(incident.getCodReconciliationId()).ifPresent(rec -> {
                long adjustedExpected = Math.max(0L, rec.getExpectedAmount() - safeRefund);
                rec.setExpectedAmount(adjustedExpected);
                rec.setDiscrepancyAmount(adjustedExpected - rec.getHandedOverAmount());
                codReconciliations.save(rec);
            });
        }
        orders.findById(incident.getOrderId()).ifPresent(order -> {
            order.setRefundAmount(safeRefund);
            order.setRefundStatus(safeRefund > 0 ? "APPROVED" : order.getRefundStatus());
            if (safeRefund > 0) order.setRefundResolvedAt(LocalDateTime.now());
            orders.save(order);
        });
        incident.setStatus(ColdChainIncidentStatus.COD_REFUND_ADJUSTED);
        return incidents.save(incident);
    }

    @Transactional
    public ColdChainIncident close(Long id, boolean isAdmin) {
        if (!isAdmin) throw new AccessDeniedException("Chỉ Admin có quyền đóng sự cố.");
        ColdChainIncident incident = requireIncident(id);
        incident.setClosedAt(Instant.now());
        incident.setStatus(ColdChainIncidentStatus.CLOSED);
        return incidents.save(incident);
    }

    private ColdChainIncident requireIncident(Long id) {
        return incidents.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy sự cố chuỗi lạnh #" + id));
    }
}

