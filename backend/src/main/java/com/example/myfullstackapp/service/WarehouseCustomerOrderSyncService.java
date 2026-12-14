package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderMessage;
import com.example.myfullstackapp.entity.OrderStatusRules;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.entity.WarehouseDocument;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.OrderMessageRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.WarehouseDocumentRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

/**
 * Synchronizes warehouse outbound handover confirmations and warehouse-side order rejections
 * directly to the Customer's {@link Order}, order message log, and Gmail notifications.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class WarehouseCustomerOrderSyncService {

    private final StockReservationRepository reservationRepository;
    private final OrderRepository orderRepository;
    private final WarehouseDocumentRepository documentRepository;
    private final OrderCancellationService orderCancellationService;
    private final InventoryService inventory;

    @Autowired(required = false)
    private OrderMessageRepository orderMessageRepository;

    @Autowired(required = false)
    private EmailService emailService;

    @Value("${app.warehouse.customer-email-override:}")
    private String customerEmailOverride = "";

    private boolean asyncEmail = true;

    public record RejectOrderResult(
            Long orderId,
            String orderCode,
            String orderStatus,
            String cancelReason,
            String warehouseName,
            String customerNotifiedEmail) {}

    void setAsyncEmail(boolean asyncEmail) {
        this.asyncEmail = asyncEmail;
    }

    void setEmailDependencies(
            EmailService emailService,
            OrderMessageRepository orderMessageRepository,
            String override) {
        this.emailService = emailService;
        this.orderMessageRepository = orderMessageRepository;
        this.customerEmailOverride = override == null ? "" : override;
    }

    /**
     * Propagates warehouse outbound handover confirmation to the customer's Order:
     * transitions CONFIRMED/PAID -> SHIPPING, attaches shipment/lot codes, logs an order message,
     * and dispatches an async HTML Gmail notification to the customer.
     */
    @Transactional
    public void onWarehouseOutboundHandedOver(
            UUID warehouseId,
            String warehouseName,
            UUID reservationId,
            String handoverReference,
            String shipmentCode,
            List<String> lotCodes,
            String actor) {
        if (reservationId == null) return;
        StockReservation reservation =
                reservationRepository.findByIdAndWarehouseId(reservationId, warehouseId).orElse(null);
        if (reservation == null || reservation.getOrderId() == null) return;

        Order order = orderRepository.findById(reservation.getOrderId()).orElse(null);
        if (order == null) return;

        String currentStatus = OrderStatusRules.normalize(order.getStatus());
        if ("CANCELLED".equals(currentStatus)
                || "REFUNDED".equals(currentStatus)
                || "DELIVERED".equals(currentStatus)) {
            return;
        }

        boolean changed = false;
        if ("CONFIRMED".equals(currentStatus) || "PAID".equals(currentStatus)) {
            order.setStatus("SHIPPING");
            changed = true;
        }
        if (shipmentCode != null
                && !shipmentCode.isBlank()
                && (order.getShipmentCode() == null || order.getShipmentCode().isBlank())) {
            order.setShipmentCode(shipmentCode.trim());
            changed = true;
        }
        if (lotCodes != null
                && !lotCodes.isEmpty()
                && (order.getLotCode() == null || order.getLotCode().isBlank())) {
            order.setLotCode(lotCodes.getFirst());
            changed = true;
        }
        if (changed) {
            orderRepository.save(order);
        }

        String safeWarehouse =
                warehouseName != null && !warehouseName.isBlank()
                        ? warehouseName.trim()
                        : "Kho lạnh AgriTrace";
        String detail =
                "Kho "
                        + safeWarehouse
                        + " đã xác nhận xuất hàng FEFO và bàn giao cho đơn vị vận chuyển"
                        + (handoverReference != null && !handoverReference.isBlank()
                                ? " (Biên bản: " + handoverReference.trim() + ")"
                                : "")
                        + (shipmentCode != null && !shipmentCode.isBlank()
                                ? " · Mã chuyến: " + shipmentCode.trim()
                                : "")
                        + ".";

        saveOrderMessage(order, safeWarehouse, actor, "WAREHOUSE_HANDOVER", detail);
        sendCustomerEmail(
                order, safeWarehouse, true, detail, shipmentCode, handoverReference, false);
    }

    /**
     * Allows warehouse staff to reject/cancel an active customer order dispatch (e.g. out of
     * quality stock after KCS hold), cancelling the real customer Order, releasing reservations,
     * cancelling draft outbound docs, recording an OrderMessage, and emailing the customer.
     */
    @Transactional
    public RejectOrderResult rejectOrderFromWarehouse(
            UUID warehouseId, UUID reservationId, String reason, String actor) {
        String cleanReason = reason == null ? "" : reason.trim();
        if (cleanReason.isBlank()) {
            throw new IllegalArgumentException(
                    "Vui lòng nhập rõ lý do từ chối / hủy xuất đơn để thông báo cho Khách hàng.");
        }
        String warehouseName = inventory.requireWarehouse(warehouseId).getName();
        StockReservation reservation =
                reservationRepository
                        .findByIdAndWarehouseId(reservationId, warehouseId)
                        .orElseThrow(
                                () -> new ResourceNotFoundException("Không tìm thấy lượt giữ hàng."));
        if (reservation.getStatus() != StockReservation.Status.ACTIVE) {
            throw new ConflictException(
                    "Chỉ có thể từ chối xuất đối với lượt giữ hàng đang hoạt động.");
        }
        Order order =
                orderRepository
                        .findById(reservation.getOrderId())
                        .orElseThrow(
                                () ->
                                        new ResourceNotFoundException(
                                                "Không tìm thấy đơn hàng tương ứng."));
        String currentStatus = OrderStatusRules.normalize(order.getStatus());
        if ("SHIPPING".equals(currentStatus)
                || "DELIVERED".equals(currentStatus)
                || "CANCELLED".equals(currentStatus)
                || "REFUNDED".equals(currentStatus)) {
            throw new ConflictException(
                    "Đơn hàng #"
                            + order.getOrderCode()
                            + " đang ở trạng thái "
                            + currentStatus
                            + ", không thể hủy từ Kho.");
        }

        boolean wasPaid = "PAID".equals(currentStatus) || order.getPaidAt() != null;

        // Cancel any DRAFT outbound docs pointing to this reservation before releasing it.
        List<WarehouseDocument> drafts =
                documentRepository.findByReservationIdAndStatus(
                        reservationId, WarehouseDocument.Status.DRAFT);
        for (WarehouseDocument draft : drafts) {
            draft.setStatus(WarehouseDocument.Status.CANCELLED);
            documentRepository.save(draft);
        }

        String fullCancelReason = "[Kho " + warehouseName + " từ chối xuất] " + cleanReason;
        orderCancellationService.applyCancellation(order, fullCancelReason);
        Order savedOrder = orderRepository.save(order);

        saveOrderMessage(savedOrder, warehouseName, actor, "WAREHOUSE_REJECTED", fullCancelReason);
        String notifiedEmail =
                sendCustomerEmail(
                        savedOrder, warehouseName, false, cleanReason, null, null, wasPaid);

        return new RejectOrderResult(
                savedOrder.getId(),
                savedOrder.getOrderCode(),
                savedOrder.getStatus(),
                savedOrder.getCancelReason(),
                warehouseName,
                notifiedEmail);
    }

    /**
     * Allows warehouse staff to reject/cancel an open customer order directly by orderId
     * (even before any reservation exists, e.g., out of stock or quality hold), updating the
     * customer Order to CANCELLED, releasing any active reservations, cancelling draft outbound
     * documents, recording an OrderMessage, and emailing the customer.
     */
    @Transactional
    public RejectOrderResult rejectOpenOrderFromWarehouse(
            UUID warehouseId, long orderId, String reason, String actor) {
        String cleanReason = reason == null ? "" : reason.trim();
        if (cleanReason.isBlank()) {
            throw new IllegalArgumentException(
                    "Vui lòng nhập rõ lý do từ chối / hủy đơn để thông báo cho Khách hàng.");
        }
        String warehouseName = inventory.requireWarehouse(warehouseId).getName();
        Order order =
                orderRepository
                        .findById(orderId)
                        .orElseThrow(
                                () ->
                                        new ResourceNotFoundException(
                                                "Không tìm thấy đơn hàng tương ứng."));
        String currentStatus = OrderStatusRules.normalize(order.getStatus());
        if ("SHIPPING".equals(currentStatus)
                || "DELIVERED".equals(currentStatus)
                || "CANCELLED".equals(currentStatus)
                || "REFUNDED".equals(currentStatus)) {
            throw new ConflictException(
                    "Đơn hàng #"
                            + order.getOrderCode()
                            + " đang ở trạng thái "
                            + currentStatus
                            + ", không thể hủy từ Kho.");
        }

        boolean wasPaid = "PAID".equals(currentStatus) || order.getPaidAt() != null;

        List<StockReservation> orderReservations = reservationRepository.findByOrderId(orderId);
        for (StockReservation res : orderReservations) {
            boolean hasDispatchedLine =
                    res.getLines() != null
                            && res.getLines().stream()
                                    .anyMatch(
                                            line ->
                                                    line.getDispatchedKg() != null
                                                            && line.getDispatchedKg().signum() > 0);
            boolean alreadyDispatched =
                    res.getStatus() == StockReservation.Status.CONSUMED || hasDispatchedLine;
            if (alreadyDispatched) {
                throw new ConflictException(
                        "Đơn hàng #"
                                + order.getOrderCode()
                                + " đã xuất kho một phần hoặc toàn bộ hàng, không thể hủy trực tiếp từ Kho.");
            }
            boolean ownedByAnotherWarehouse =
                    res.getWarehouseId() != null
                            && !warehouseId.equals(res.getWarehouseId())
                            && res.getStatus() == StockReservation.Status.ACTIVE;
            if (ownedByAnotherWarehouse) {
                throw new ConflictException(
                        "Đơn hàng #"
                                + order.getOrderCode()
                                + " đang được kho khác giữ hàng và xử lý, kho hiện tại không có quyền hủy.");
            }
        }

        for (StockReservation res : orderReservations) {
            List<WarehouseDocument> drafts =
                    documentRepository.findByReservationIdAndStatus(
                            res.getId(), WarehouseDocument.Status.DRAFT);
            for (WarehouseDocument draft : drafts) {
                draft.setStatus(WarehouseDocument.Status.CANCELLED);
                documentRepository.save(draft);
            }
        }

        String fullCancelReason = "[Kho " + warehouseName + " từ chối xuất] " + cleanReason;
        orderCancellationService.applyCancellation(order, fullCancelReason);
        Order savedOrder = orderRepository.save(order);

        saveOrderMessage(savedOrder, warehouseName, actor, "WAREHOUSE_REJECTED", fullCancelReason);
        String notifiedEmail =
                sendCustomerEmail(
                        savedOrder, warehouseName, false, cleanReason, null, null, wasPaid);

        return new RejectOrderResult(
                savedOrder.getId(),
                savedOrder.getOrderCode(),
                savedOrder.getStatus(),
                savedOrder.getCancelReason(),
                warehouseName,
                notifiedEmail);
    }

    private void saveOrderMessage(
            Order order, String warehouseName, String actor, String messageType, String body) {
        if (orderMessageRepository == null || order.getOrderCode() == null) return;
        try {
            orderMessageRepository.save(
                    OrderMessage.builder()
                            .orderCode(order.getOrderCode())
                            .farmName(warehouseName)
                            .senderRole("WAREHOUSE")
                            .senderName(
                                    actor != null && !actor.isBlank()
                                            ? "Kho " + warehouseName + " (" + actor + ")"
                                            : "Kho " + warehouseName)
                            .senderEmail(actor)
                            .message(body)
                            .channel("SHOP")
                            .messageType(messageType)
                            .createdAt(LocalDateTime.now())
                            .isRead(false)
                            .build());
        } catch (Exception ex) {
            log.warn(
                    "Không thể lưu lịch sử tin nhắn kho cho đơn #{}: {}",
                    order.getOrderCode(),
                    ex.getMessage());
        }
    }

    private String sendCustomerEmail(
            Order order,
            String warehouseName,
            boolean approved,
            String detailNote,
            String shipmentCode,
            String handoverReference,
            boolean wasPaid) {
        String recipient = resolveCustomerEmail(order);
        if (recipient == null || emailService == null) {
            return recipient;
        }
        Runnable task =
                () -> {
                    try {
                        emailService.sendCustomerOrderWarehouseDecisionEmail(
                                recipient,
                                order.getReceiverName(),
                                order.getOrderCode(),
                                warehouseName,
                                approved,
                                detailNote,
                                shipmentCode,
                                handoverReference,
                                wasPaid);
                    } catch (Exception ex) {
                        log.warn(
                                "Không thể gửi email thông báo quyết định kho cho đơn #{} tới {}: {}",
                                order.getOrderCode(),
                                recipient,
                                ex.getMessage());
                    }
                };
        if (asyncEmail) {
            CompletableFuture.runAsync(task);
        } else {
            task.run();
        }
        return recipient;
    }

    String resolveCustomerEmail(Order order) {
        if (customerEmailOverride != null
                && !customerEmailOverride.isBlank()
                && customerEmailOverride.contains("@")) {
            return customerEmailOverride.trim();
        }
        if (order != null
                && order.getUserEmail() != null
                && order.getUserEmail().contains("@")) {
            return order.getUserEmail().trim();
        }
        return null;
    }
}
