package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.CodReconciliationRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class CodReconciliationService {
    private final CodReconciliationRepository reconciliations;
    private final OrderRepository orders;
    private final ShipmentRepository shipments;

    @Transactional
    public CodReconciliation ensureForCodDelivery(Order order, Shipment shipment) {
        if (order == null || shipment == null || order.getId() == null || shipment.getId() == null) return null;
        if (!"COD".equalsIgnoreCase(order.getPaymentMethod())) return null;
        return reconciliations.findByOrderIdAndShipmentId(order.getId(), shipment.getId())
                .orElseGet(() -> reconciliations.save(CodReconciliation.builder()
                        .orderId(order.getId())
                        .shipmentId(shipment.getId())
                        .expectedAmount(order.getTotal() == null ? 0L : order.getTotal())
                        .status(CodReconciliationStatus.PENDING_COLLECTION)
                        .note("Chờ tài xế thu hộ và nộp đối soát COD.")
                        .build()));
    }

    @Transactional(readOnly = true)
    public List<CodReconciliation> list(String actorEmail, boolean isAdmin) {
        if (isAdmin) return reconciliations.findAll();
        List<Long> shipmentIds = shipments.findByDistributorEmailIgnoreCaseOrderByCreatedAtDesc(actorEmail)
                .stream().map(Shipment::getId).toList();
        return shipmentIds.isEmpty() ? List.of() : reconciliations.findByShipmentIdInOrderByCreatedAtDesc(shipmentIds);
    }

    @Transactional
    public CodReconciliation collect(Long id, long collectedAmount, String evidence, String note, String actorEmail, boolean isAdmin) {
        CodReconciliation rec = requireAccessible(id, actorEmail, isAdmin);
        if (rec.getStatus() != CodReconciliationStatus.PENDING_COLLECTION) {
            throw new ConflictException("Đối soát COD không ở trạng thái chờ thu tiền.");
        }
        rec.setCollectedAmount(Math.max(0L, collectedAmount));
        rec.setDiscrepancyAmount(rec.getExpectedAmount() - rec.getCollectedAmount());
        if (evidence != null && !evidence.isBlank()) rec.setEvidence(evidence.trim());
        if (note != null && !note.isBlank()) rec.setNote(note.trim());
        rec.setStatus(CodReconciliationStatus.COLLECTED);
        return reconciliations.save(rec);
    }

    @Transactional
    public CodReconciliation handOver(Long id, long handedOverAmount, String evidence, String note, String actorEmail, boolean isAdmin) {
        CodReconciliation rec = requireAccessible(id, actorEmail, isAdmin);
        if (rec.getStatus() != CodReconciliationStatus.COLLECTED && rec.getStatus() != CodReconciliationStatus.PENDING_COLLECTION) {
            throw new ConflictException("Đối soát COD không thể nộp bàn giao từ trạng thái " + rec.getStatus());
        }
        if (rec.getStatus() == CodReconciliationStatus.PENDING_COLLECTION) {
            rec.setCollectedAmount(Math.max(0L, handedOverAmount));
        }
        rec.setHandedOverAmount(Math.max(0L, handedOverAmount));
        rec.setDiscrepancyAmount(rec.getExpectedAmount() - rec.getHandedOverAmount());
        if (evidence != null && !evidence.isBlank()) rec.setEvidence(evidence.trim());
        if (note != null && !note.isBlank()) rec.setNote(note.trim());
        rec.setStatus(CodReconciliationStatus.HANDED_OVER);
        return reconciliations.save(rec);
    }

    @Transactional
    public CodReconciliation verify(Long id, String note, String adminEmail, boolean isAdmin) {
        if (!isAdmin) {
            throw new AccessDeniedException("Chỉ Admin có quyền xác nhận đối soát COD.");
        }
        CodReconciliation rec = reconciliations.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiếu đối soát COD #" + id));
        if (rec.getStatus() != CodReconciliationStatus.HANDED_OVER && rec.getStatus() != CodReconciliationStatus.DISCREPANCY) {
            throw new ConflictException("Chỉ có thể duyệt đối soát khi Distributor đã nộp tiền.");
        }
        rec.setVerifiedBy(adminEmail);
        rec.setVerifiedAt(Instant.now());
        if (note != null && !note.isBlank()) rec.setNote(note.trim());
        long discrepancy = rec.getExpectedAmount() - rec.getHandedOverAmount();
        rec.setDiscrepancyAmount(discrepancy);
        if (discrepancy == 0L) {
            rec.setStatus(CodReconciliationStatus.VERIFIED);
            orders.findById(rec.getOrderId()).ifPresent(order -> {
                if (order.getPaidAt() == null) order.setPaidAt(LocalDateTime.now());
                if (order.getPaymentRef() == null) order.setPaymentRef("COD-PAID-" + order.getOrderCode());
                orders.save(order);
            });
        } else {
            rec.setStatus(CodReconciliationStatus.DISCREPANCY);
        }
        return reconciliations.save(rec);
    }

    private CodReconciliation requireAccessible(Long id, String actorEmail, boolean isAdmin) {
        CodReconciliation rec = reconciliations.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiếu đối soát COD #" + id));
        if (isAdmin) return rec;
        Shipment shipment = shipments.findById(rec.getShipmentId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy chuyến của phiếu đối soát COD"));
        if (!actorEmail.equalsIgnoreCase(shipment.getDistributorEmail())) {
            throw new AccessDeniedException("Bạn không có quyền truy cập phiếu đối soát COD này");
        }
        return rec;
    }
}

