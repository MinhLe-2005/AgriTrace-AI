package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.Farm;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.OrderMessage;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.repository.FarmRepository;
import com.example.myfullstackapp.repository.OrderMessageRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.service.FarmerOwnershipResolver;
import com.example.myfullstackapp.service.LoyaltyService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.*;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.SendTo;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/orders")
@RequiredArgsConstructor
@Slf4j
public class OrderMessageController {

    private final OrderRepository orderRepository;
    private final OrderMessageRepository orderMessageRepository;
    private final UserRepository userRepository;
    private final FarmRepository farmRepository;
    private final FarmerOwnershipResolver ownershipResolver;
    private final LoyaltyService loyaltyService;
    private final SimpMessagingTemplate messagingTemplate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.repository.ShipmentRepository shipmentRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.service.DistributorNotificationService distributorNotificationService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.service.StockReservationService stockReservations;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.repository.ProductRepository productRepository;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SendMessageRequest {
        private String senderRole; // "CUSTOMER", "FARMER", "ADMIN"
        private String senderName;
        private String senderEmail;
        @NotBlank(message = "Nội dung tin nhắn không được để trống")
        private String message;
        private String imageUrl;
        private String messageType; // "CHAT", "DISPUTE_SUBMITTED", "SUPPORT_ESCALATED", etc.
        private String channel; // "SHOP" (Customer <-> Farmer) or "ADMIN" (Customer <-> Admin)
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class EscalateSupportRequest {
        private String reason;
        private String customerName;
        private String customerEmail;
        private String role; // optional: CUSTOMER, FARMER, DISTRIBUTOR
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CreateDisputeRequest {
        @NotBlank(message = "Vui lòng chọn lý do khiếu nại")
        private String reason;
        private String solution; // "REFUND_MONEY", "REPLACE_GOODS", "VOUCHER"
        private Long amount;
        private String photoUrl;
        private String note;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ResolveDisputeRequest {
        @NotBlank(message = "Hành động duyệt (APPROVE/REJECT) không được để trống")
        private String action; // "APPROVE" or "REJECT"
        private String note;
        private Long refundAmount;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ConversationSummary {
        private String orderCode;
        private String customerName;
        private String customerPhone;
        private String customerEmail;
        private String farmName;
        private String productSummary;
        private Long total;
        private String orderStatus;
        private String refundStatus;
        private String refundReason;
        private String lastMessage;
        private LocalDateTime lastMessageTime;
        private int messageCount;
        private boolean hasPendingDispute;
        private boolean adminSupportRequested;
        private LocalDateTime adminSupportRequestedAt;
        private int unreadCount;
        private String shipmentCode;
        private String driverName;
        private String driverPhone;
        private String channel;
        private boolean hasChatReport;
        private String reporterRole;
        private boolean adminThreadActive;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ChatReportRequest {
        private String sourceChannel; // "SHOP" or "DELIVERY"
        private String reporterRole;  // "CUSTOMER", "FARMER", "DISTRIBUTOR"
        @NotBlank(message = "Vui lòng chọn hoặc nhập lý do báo cáo")
        private String reason;
        private String note;
        private Long reportedMessageId;
        private Boolean includeTranscript = Boolean.TRUE;
        private String reporterName;
        private String reporterEmail;
    }

    /**
     * Lấy danh sách tin nhắn theo mã đơn hàng và kênh chat ("SHOP" hoặc "ADMIN").
     * Không tự sinh tin nhắn mẫu giả lập khi GET.
     */
    @GetMapping("/{orderCode}/messages")
    @Transactional
    public ApiResponse<List<OrderMessage>> getMessages(
            @PathVariable String orderCode,
            @RequestParam(required = false, defaultValue = "SHOP") String channel,
            @RequestParam(required = false) String viewerRole,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        String targetChannel = normalizeChannel(channel);
        String effectiveViewer = resolveEffectiveViewerRole(viewerRole, authentication);

        orderRepository.findByOrderCode(cleanCode)
                .ifPresent(order -> assertChannelAccess(order, targetChannel, effectiveViewer, authentication));

        List<OrderMessage> channelMessages = filterByChannel(
                orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc(cleanCode),
                targetChannel
        );

        // Chỉ đánh dấu đã đọc những tin nhắn đến từ phía đối tác theo đúng vai trò đang mở hội thoại
        if (!channelMessages.isEmpty() && effectiveViewer != null) {
            List<OrderMessage> toUpdate = new ArrayList<>();
            for (OrderMessage m : channelMessages) {
                if (!m.isRead() && !effectiveViewer.equalsIgnoreCase(m.getSenderRole())) {
                    m.setRead(true);
                    toUpdate.add(m);
                }
            }
            if (!toUpdate.isEmpty()) {
                orderMessageRepository.saveAll(toUpdate);
            }
        }

        return ApiResponse.ok("Lấy lịch sử tin nhắn thành công", channelMessages);
    }

    /**
     * Đánh dấu tin nhắn trong một kênh chat của đơn hàng là đã đọc đối với vai trò hiện tại.
     */
    @PatchMapping("/{orderCode}/messages/read")
    @Transactional
    public ApiResponse<Void> markAsRead(
            @PathVariable String orderCode,
            @RequestParam(required = false, defaultValue = "SHOP") String channel,
            @RequestParam(required = false) String viewerRole,
            @RequestParam(required = false) String readerRole,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        String targetChannel = normalizeChannel(channel);
        String requestedRole = (viewerRole != null && !viewerRole.isBlank()) ? viewerRole : readerRole;
        String effectiveViewer = resolveEffectiveViewerRole(requestedRole, authentication);

        orderRepository.findByOrderCode(cleanCode)
                .ifPresent(order -> assertChannelAccess(order, targetChannel, effectiveViewer, authentication));

        List<OrderMessage> messages = filterByChannel(
                orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc(cleanCode),
                targetChannel
        );
        List<OrderMessage> toUpdate = new ArrayList<>();
        for (OrderMessage m : messages) {
            boolean isFromOtherSide = effectiveViewer == null || !effectiveViewer.equalsIgnoreCase(m.getSenderRole());
            if (!m.isRead() && isFromOtherSide) {
                m.setRead(true);
                toUpdate.add(m);
            }
        }
        if (!toUpdate.isEmpty()) {
            orderMessageRepository.saveAll(toUpdate);
        }
        return ApiResponse.ok("Đã đánh dấu đã đọc thành công", null);
    }

    /**
     * Gửi tin nhắn mới trong kênh chat riêng ("SHOP": Khách <-> Nông trại, "ADMIN": Khách <-> Admin CSKH, "DELIVERY": Khách <-> Nhà phân phối/Tài xế).
     */
    @PostMapping("/{orderCode}/messages")
    @Transactional
    public ApiResponse<OrderMessage> sendMessage(
            @PathVariable String orderCode,
            @Valid @RequestBody SendMessageRequest request,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        Order order = orderRepository.findByOrderCode(cleanCode)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + cleanCode));

        String farmName = resolveFarmName(order);
        String role = resolveEffectiveSenderRole(request.getSenderRole(), authentication);
        String requestedChannel = normalizeChannel(request.getChannel());
        String targetChannel;
        if ("ADMIN".equals(role)) {
            targetChannel = isAdminChannel(requestedChannel) ? requestedChannel : "ADMIN";
        } else if ("FARMER".equals(role)) {
            targetChannel = "ADMIN_FARMER".equals(requestedChannel) ? "ADMIN_FARMER" : "SHOP";
        } else if ("DISTRIBUTOR".equals(role)) {
            targetChannel = "ADMIN_DELIVERY".equals(requestedChannel) ? "ADMIN_DELIVERY" : "DELIVERY";
        } else {
            targetChannel = isAdminChannel(requestedChannel) ? "ADMIN" : ("DELIVERY".equals(requestedChannel) ? "DELIVERY" : "SHOP");
        }

        assertChannelAccess(order, targetChannel, role, authentication);

        String senderName = resolveSenderDisplayName(role, request.getSenderName(), order, authentication, farmName);
        String senderEmail = request.getSenderEmail() != null && !request.getSenderEmail().isBlank()
                ? request.getSenderEmail().trim()
                : (authentication != null ? authentication.getName() : order.getUserEmail());

        if (isAdminChannel(targetChannel) && !"ADMIN".equals(role) && !Boolean.TRUE.equals(order.getAdminSupportRequested())) {
            order.setAdminSupportRequested(true);
            order.setAdminSupportRequestedAt(LocalDateTime.now());
            orderRepository.save(order);
        }

        OrderMessage msg = OrderMessage.builder()
                .orderCode(cleanCode)
                .farmName(farmName)
                .senderRole(role)
                .senderName(senderName)
                .senderEmail(senderEmail)
                .message(request.getMessage().trim())
                .imageUrl(request.getImageUrl())
                .channel(targetChannel)
                .messageType(request.getMessageType() != null ? request.getMessageType() : "CHAT")
                .createdAt(LocalDateTime.now())
                .isRead(false)
                .build();

        OrderMessage saved = orderMessageRepository.save(msg);
        broadcastOrderMessage(cleanCode, saved);
        if (isAdminChannel(targetChannel)) {
            broadcastAdminInboxEvent(cleanCode, "ADMIN_MESSAGE", senderName);
        } else if ("DELIVERY".equals(targetChannel) && "CUSTOMER".equals(role)) {
            notifyAssignedDistributorOfMessage(order, cleanCode, saved.getMessage());
        }
        return ApiResponse.ok("Gửi tin nhắn thành công", saved);
    }

    /**
     * Báo cáo một đoạn chat 2 người (SHOP hoặc DELIVERY) lên Quản trị viên (Admin).
     * Chỉ ghi vào kênh Admin riêng tương ứng với người báo cáo để giữ riêng tư cuộc trò chuyện 2 người.
     */
    @PostMapping("/{orderCode}/report-chat")
    @Transactional
    public ApiResponse<Map<String, Object>> reportChat(
            @PathVariable String orderCode,
            @Valid @RequestBody ChatReportRequest request,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        Order order = orderRepository.findByOrderCode(cleanCode)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + cleanCode));

        String reporterRole = resolveEffectiveSenderRole(
                request.getReporterRole() != null ? request.getReporterRole() : "CUSTOMER",
                authentication
        );
        if ("ADMIN".equals(reporterRole)) {
            throw new IllegalArgumentException("Quản trị viên không cần tự báo cáo đoạn chat.");
        }

        String requestedSource = request.getSourceChannel() != null ? normalizeChannel(request.getSourceChannel()) : null;
        String sourceChannel;
        if ("FARMER".equals(reporterRole)) {
            sourceChannel = "SHOP";
        } else if ("DISTRIBUTOR".equals(reporterRole)) {
            sourceChannel = "DELIVERY";
        } else {
            sourceChannel = "DELIVERY".equals(requestedSource) ? "DELIVERY" : "SHOP";
        }

        assertChannelAccess(order, sourceChannel, reporterRole, authentication);

        String targetAdminChannel = resolveAdminChannelForRole(reporterRole);
        String farmName = resolveFarmName(order);
        String reporterName = resolveSenderDisplayName(reporterRole, request.getReporterName(), order, authentication, farmName);
        String reporterEmail = request.getReporterEmail() != null && !request.getReporterEmail().isBlank()
                ? request.getReporterEmail().trim()
                : (authentication != null ? authentication.getName() : order.getUserEmail());

        List<OrderMessage> sourceMsgs = filterByChannel(
                orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc(cleanCode),
                sourceChannel
        );

        OrderMessage reportedSpecificMsg = null;
        if (request.getReportedMessageId() != null) {
            reportedSpecificMsg = sourceMsgs.stream()
                    .filter(m -> Objects.equals(m.getId(), request.getReportedMessageId()))
                    .findFirst()
                    .orElse(null);
        }

        StringBuilder reportContent = new StringBuilder();
        String roleLabel = "FARMER".equals(reporterRole)
                ? "Nhà vườn"
                : ("DISTRIBUTOR".equals(reporterRole) ? "Giao hàng / Tài xế" : "Khách hàng");
        String channelLabel = "DELIVERY".equals(sourceChannel) ? "Khách hàng ↔ Giao hàng" : "Khách hàng ↔ Nhà vườn";

        reportContent.append("[Báo cáo đoạn chat gửi Admin]\n");
        reportContent.append("• Người báo cáo: ").append(reporterName).append(" (").append(roleLabel).append(")\n");
        reportContent.append("• Đoạn chat bị báo cáo: ").append(channelLabel).append(" (Đơn #").append(cleanCode).append(")\n");
        reportContent.append("• Lý do: ").append(request.getReason().trim());
        if (request.getNote() != null && !request.getNote().isBlank()) {
            reportContent.append("\n• Mô tả thêm: ").append(request.getNote().trim());
        }

        if (reportedSpecificMsg != null) {
            String preview = reportedSpecificMsg.getMessage() == null ? "" : reportedSpecificMsg.getMessage().trim();
            if (preview.length() > 300) preview = preview.substring(0, 297) + "...";
            reportContent.append("\n• Tin nhắn bị báo cáo [").append(reportedSpecificMsg.getSenderName()).append("]: \"")
                    .append(preview).append("\"");
        }

        boolean attachTranscript = request.getIncludeTranscript() == null || Boolean.TRUE.equals(request.getIncludeTranscript());
        if (attachTranscript && !sourceMsgs.isEmpty()) {
            int fromIdx = Math.max(0, sourceMsgs.size() - 8);
            List<OrderMessage> excerpt = sourceMsgs.subList(fromIdx, sourceMsgs.size());
            reportContent.append("\n\n--- Trích đoạn hội thoại gần nhất (hệ thống đính kèm) ---");
            for (OrderMessage m : excerpt) {
                String line = m.getMessage() == null ? "" : m.getMessage().replace("\n", " ").trim();
                if (line.length() > 180) line = line.substring(0, 177) + "...";
                String marker = Objects.equals(m.getId(), request.getReportedMessageId()) ? " [ĐÃ BÁO CÁO]" : "";
                String timeText = m.getCreatedAt() != null
                        ? String.format("%02d:%02d", m.getCreatedAt().getHour(), m.getCreatedAt().getMinute())
                        : "";
                reportContent.append("\n[").append(timeText).append("] ")
                        .append(m.getSenderName()).append(" (").append(m.getSenderRole()).append(")")
                        .append(marker).append(": ").append(line);
            }
        }

        order.setAdminSupportRequested(true);
        if (order.getAdminSupportRequestedAt() == null) {
            order.setAdminSupportRequestedAt(LocalDateTime.now());
        }
        Order savedOrder = orderRepository.save(order);

        OrderMessage reportMsg = OrderMessage.builder()
                .orderCode(cleanCode)
                .farmName(farmName)
                .senderRole(reporterRole)
                .senderName(reporterName)
                .senderEmail(reporterEmail)
                .message(reportContent.toString())
                .imageUrl(reportedSpecificMsg != null ? reportedSpecificMsg.getImageUrl() : null)
                .channel(targetAdminChannel)
                .messageType("CHAT_REPORTED")
                .createdAt(LocalDateTime.now())
                .isRead(false)
                .build();

        OrderMessage savedMsg = orderMessageRepository.save(reportMsg);
        broadcastOrderMessage(cleanCode, savedMsg);
        broadcastAdminInboxEvent(cleanCode, "CHAT_REPORTED", reporterName);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("order", savedOrder);
        result.put("message", savedMsg);
        result.put("channel", targetAdminChannel);
        return ApiResponse.ok("Đã gửi báo cáo đoạn chat qua Quản trị viên xử lý riêng tư.", result);
    }

    /**
     * Khách hàng / Nhà vườn / Giao hàng bấm nút "Liên hệ Admin" để mở kênh chat riêng 1-1 với Quản trị viên.
     */
    @PostMapping("/{orderCode}/support-escalate")
    @Transactional
    public ApiResponse<Map<String, Object>> escalateToAdmin(
            @PathVariable String orderCode,
            @RequestBody(required = false) EscalateSupportRequest request,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        Order order = orderRepository.findByOrderCode(cleanCode)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + cleanCode));

        String callerRole = resolveEffectiveSenderRole(request != null ? request.getRole() : null, authentication);
        if ("ADMIN".equals(callerRole)) {
            callerRole = "CUSTOMER";
        }
        String targetChannel = resolveAdminChannelForRole(callerRole);
        String sourceCheckChannel = "FARMER".equals(callerRole) ? "SHOP" : ("DISTRIBUTOR".equals(callerRole) ? "DELIVERY" : "ADMIN");
        assertChannelAccess(order, sourceCheckChannel, callerRole, authentication);

        List<OrderMessage> existingOnChannel = filterByChannel(
                orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc(cleanCode),
                targetChannel
        );
        boolean firstEscalation = "ADMIN".equals(targetChannel)
                ? !Boolean.TRUE.equals(order.getAdminSupportRequested())
                : existingOnChannel.isEmpty();

        order.setAdminSupportRequested(true);
        if (order.getAdminSupportRequestedAt() == null) {
            order.setAdminSupportRequestedAt(LocalDateTime.now());
        }
        Order savedOrder = orderRepository.save(order);

        String senderDisplay = resolveSenderDisplayName(
                callerRole,
                request != null ? request.getCustomerName() : null,
                order,
                authentication,
                resolveFarmName(order)
        );
        String senderEmail = (request != null && request.getCustomerEmail() != null && !request.getCustomerEmail().isBlank())
                ? request.getCustomerEmail().trim()
                : (authentication != null ? authentication.getName() : order.getUserEmail());
        String reason = request != null && request.getReason() != null ? request.getReason().trim() : "";

        String callerLabel = "FARMER".equals(callerRole)
                ? "Nhà vườn"
                : ("DISTRIBUTOR".equals(callerRole) ? "Giao hàng / Tài xế" : "Khách hàng");

        OrderMessage savedMsg = null;
        if (firstEscalation || !reason.isBlank()) {
            StringBuilder content = new StringBuilder();
            content.append("[Yêu cầu Hỗ trợ Tổng đài]\n");
            content.append(callerLabel).append(" ").append(senderDisplay)
                    .append(" cần Quản trị viên hỗ trợ trực tiếp cho đơn hàng #").append(cleanCode).append(".");
            if (!reason.isBlank()) {
                content.append("\nNội dung cần hỗ trợ: ").append(reason);
            }

            OrderMessage escalateMsg = OrderMessage.builder()
                    .orderCode(cleanCode)
                    .farmName(resolveFarmName(order))
                    .senderRole(callerRole)
                    .senderName(senderDisplay)
                    .senderEmail(senderEmail)
                    .message(content.toString())
                    .channel(targetChannel)
                    .messageType("SUPPORT_ESCALATED")
                    .createdAt(LocalDateTime.now())
                    .isRead(false)
                    .build();

            savedMsg = orderMessageRepository.save(escalateMsg);
            broadcastOrderMessage(cleanCode, savedMsg);
        }

        broadcastAdminInboxEvent(cleanCode, "SUPPORT_ESCALATED", senderDisplay);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("order", savedOrder);
        result.put("message", savedMsg);
        result.put("channel", targetChannel);
        return ApiResponse.ok("Đã kết nối Tổng đài CSKH! Quản trị viên đã tiếp nhận yêu cầu cho đơn #" + cleanCode + ".", result);
    }

    /**
     * Khách hàng gửi Yêu cầu Trả hàng / Hoàn tiền (Khiếu nại).
     */
    @PostMapping("/{orderCode}/dispute")
    @Transactional
    public ApiResponse<Order> createDispute(
            @PathVariable String orderCode,
            @Valid @RequestBody CreateDisputeRequest request,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        Order order = orderRepository.findByOrderCode(cleanCode)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + cleanCode));

        long refundAmt = request.getAmount() != null && request.getAmount() > 0
                ? request.getAmount()
                : (order.getTotal() != null ? order.getTotal() : 0L);

        order.setRefundStatus("PENDING");
        order.setRefundReason(request.getReason().trim());
        order.setRefundSolution(request.getSolution() != null ? request.getSolution() : "REFUND_MONEY");
        order.setRefundAmount(refundAmt);
        order.setRefundPhotoUrl(request.getPhotoUrl());
        order.setRefundNote(request.getNote());
        order.setRefundRequestedAt(LocalDateTime.now());
        order.setAdminSupportRequested(true);
        if (order.getAdminSupportRequestedAt() == null) {
            order.setAdminSupportRequestedAt(LocalDateTime.now());
        }

        Order saved = orderRepository.save(order);

        String solutionText = "Hoàn tiền " + String.format("%,d", refundAmt) + " đ";
        if ("REPLACE_GOODS".equalsIgnoreCase(request.getSolution())) solutionText = "Đổi giao bù combo mới";
        if ("VOUCHER".equalsIgnoreCase(request.getSolution())) solutionText = "Nhận Voucher đền bù 100%";

        String disputeMsgContent = "[Yêu cầu Trả hàng / Hoàn tiền]\n"
                + "• Lý do: " + request.getReason().trim() + "\n"
                + "• Giải pháp mong muốn: " + solutionText + "\n"
                + (request.getNote() != null && !request.getNote().isBlank() ? "• Ghi chú: " + request.getNote().trim() + "\n" : "")
                + "• Đã chuyển Quản trị viên Tổng đài & Chủ nông trại kiểm tra đối soát.";

        String customerName = resolveSenderDisplayName("CUSTOMER", null, order, authentication, resolveFarmName(order));
        String customerEmail = authentication != null ? authentication.getName() : order.getUserEmail();
        String farmName = resolveFarmName(order);
        LocalDateTime now = LocalDateTime.now();

        // Lưu thông báo khiếu nại vào kênh ADMIN (để Admin & Khách trao đổi giải quyết) và kênh SHOP (để Nhà vườn nắm thông tin đơn)
        for (String targetChannel : List.of("ADMIN", "SHOP")) {
            OrderMessage disputeMsg = OrderMessage.builder()
                    .orderCode(cleanCode)
                    .farmName(farmName)
                    .senderRole("CUSTOMER")
                    .senderName(customerName)
                    .senderEmail(customerEmail)
                    .message(disputeMsgContent)
                    .imageUrl(request.getPhotoUrl())
                    .channel(targetChannel)
                    .messageType("DISPUTE_SUBMITTED")
                    .createdAt(now)
                    .isRead(false)
                    .build();
            OrderMessage savedDisputeMsg = orderMessageRepository.save(disputeMsg);
            broadcastOrderMessage(cleanCode, savedDisputeMsg);
        }

        broadcastAdminInboxEvent(cleanCode, "DISPUTE_SUBMITTED", customerName);
        log.info("Khách hàng {} đã gửi khiếu nại hoàn tiền cho đơn #{}: {}", customerName, cleanCode, request.getReason());

        return ApiResponse.ok("Gửi yêu cầu trả hàng / hoàn tiền thành công! Đội ngũ đang xử lý.", saved);
    }

    /**
     * Quản trị viên (Admin) hoặc Nhà vườn duyệt / từ chối khiếu nại hoàn tiền.
     */
    @PatchMapping("/{orderCode}/dispute/resolve")
    @org.springframework.security.access.prepost.PreAuthorize("hasAnyRole('ADMIN', 'FARMER')")
    @Transactional
    public ApiResponse<Order> resolveDispute(
            @PathVariable String orderCode,
            @Valid @RequestBody ResolveDisputeRequest request,
            Authentication authentication
    ) {
        String cleanCode = normalizeOrderCode(orderCode);
        Order order = orderRepository.findByOrderCode(cleanCode)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + cleanCode));

        boolean isFarmerActor = ownershipResolver.isStrictFarmerSession(authentication);
        String actorRole = isFarmerActor ? "FARMER" : "ADMIN";
        String targetChannel = isFarmerActor ? "SHOP" : "ADMIN";
        String farmName = resolveFarmName(order);
        String actorName = resolveSenderDisplayName(actorRole, null, order, authentication, farmName);

        boolean isApprove = "APPROVE".equalsIgnoreCase(request.getAction());
        String adminNote = request.getNote() != null && !request.getNote().isBlank()
                ? request.getNote().trim()
                : (isApprove ? "Đã duyệt hoàn tiền thỏa đáng cho khách." : "Từ chối khiếu nại do chưa đủ căn cứ.");

        if (isApprove) {
            order.setRefundStatus("APPROVED");
            order.setStatus("REFUNDED");
            if (request.getRefundAmount() != null && request.getRefundAmount() > 0) {
                order.setRefundAmount(request.getRefundAmount());
            }
            order.setRefundResolvedAt(LocalDateTime.now());
            order.setRefundNote(adminNote);

            if (stockReservations != null && order.getId() != null) {
                try {
                    stockReservations.releaseForClosedOrder(order.getId());
                } catch (Exception e) {
                    log.warn("Non-fatal releasing reservations for refunded order #{}: {}", order.getOrderCode(), e.getMessage());
                }
            }
            try {
                loyaltyService.revokeOrderPoints(order.getUserEmail(), order.getOrderCode(), order.getTotal() != null ? order.getTotal() : 0L);
            } catch (Exception e) {
                log.warn("Non-fatal revoking points: {}", e.getMessage());
            }

            String approvedText = "[Đã duyệt hoàn tiền]\n"
                    + "Yêu cầu hoàn tiền đơn #" + cleanCode + " đã được " + actorName + " chấp thuận.\n"
                    + "Số tiền: " + String.format("%,d", order.getRefundAmount() != null ? order.getRefundAmount() : order.getTotal()) + " đ.\n"
                    + "Ghi chú: " + adminNote;

            OrderMessage savedMsg = orderMessageRepository.save(OrderMessage.builder()
                    .orderCode(cleanCode)
                    .farmName(farmName)
                    .senderRole(actorRole)
                    .senderName(actorName)
                    .senderEmail(authentication != null ? authentication.getName() : null)
                    .message(approvedText)
                    .channel(targetChannel)
                    .messageType("DISPUTE_APPROVED")
                    .createdAt(LocalDateTime.now())
                    .build());
            broadcastOrderMessage(cleanCode, savedMsg);
        } else {
            order.setRefundStatus("REJECTED");
            order.setRefundResolvedAt(LocalDateTime.now());
            order.setRefundNote(adminNote);

            String rejectedText = "[Từ chối khiếu nại hoàn tiền]\n"
                    + "Yêu cầu khiếu nại đơn #" + cleanCode + " không được chấp thuận.\n"
                    + "Lý do: " + adminNote + "\n"
                    + "Nếu cần giải đáp thêm, quý khách vui lòng nhắn trực tiếp tại đây hoặc gọi Hotline 1900 888 666.";

            OrderMessage savedMsg = orderMessageRepository.save(OrderMessage.builder()
                    .orderCode(cleanCode)
                    .farmName(farmName)
                    .senderRole(actorRole)
                    .senderName(actorName)
                    .senderEmail(authentication != null ? authentication.getName() : null)
                    .message(rejectedText)
                    .channel(targetChannel)
                    .messageType("DISPUTE_REJECTED")
                    .createdAt(LocalDateTime.now())
                    .build());
            broadcastOrderMessage(cleanCode, savedMsg);
        }

        Order saved = orderRepository.save(order);
        broadcastAdminInboxEvent(cleanCode, isApprove ? "DISPUTE_APPROVED" : "DISPUTE_REJECTED", resolveRealCustomerName(saved));
        return ApiResponse.ok(isApprove ? "Đã duyệt hoàn tiền thành công!" : "Đã từ chối khiếu nại đơn hàng.", saved);
    }

    /**
     * Hộp thư đến (Inbox) tách biệt chuẩn nghiệp vụ theo vai trò:
     * - CUSTOMER: các đơn của khách hàng đó (trao đổi riêng với Shop / Admin).
     * - FARMER: chỉ đơn thuộc trang trại của Nông dân đang đăng nhập, và chỉ tính tin nhắn kênh SHOP.
     * - ADMIN: chỉ đơn có yêu cầu Hỗ trợ tổng đài hoặc Khiếu nại hoàn tiền, và chỉ hiển thị kênh ADMIN.
     */
    @GetMapping("/messages/inbox")
    public ApiResponse<List<ConversationSummary>> getInbox(
            @RequestParam(required = false) String farmName,
            @RequestParam(required = false) String farmNames,
            @RequestParam(required = false) String ownerId,
            @RequestParam(required = false) String customerEmail,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String viewerRole,
            @RequestParam(required = false) String channel,
            Authentication authentication
    ) {
        String effectiveViewer = resolveEffectiveViewerRole(viewerRole, authentication);
        if (effectiveViewer == null) {
            if (customerEmail != null && !customerEmail.isBlank()) effectiveViewer = "CUSTOMER";
            else if (ownerId != null && !ownerId.isBlank()) effectiveViewer = "FARMER";
            else if (farmName != null && !farmName.isBlank()) effectiveViewer = "FARMER";
            else if (farmNames != null && !farmNames.isBlank()) effectiveViewer = "FARMER";
            else effectiveViewer = "ADMIN";
        }

        String effectiveOwnerId = null;
        List<Farm> ownedFarms = Collections.emptyList();
        List<Farm> allFarms = farmRepository.findAllByOrderByIdAsc();
        if ("FARMER".equals(effectiveViewer)) {
            if (ownershipResolver.isStrictFarmerSession(authentication)) {
                effectiveOwnerId = ownershipResolver.resolveAuthenticatedOwnerId(authentication).orElse(ownerId);
            } else if (ownerId != null && !ownerId.isBlank()) {
                effectiveOwnerId = ownerId.trim();
            }
            if (effectiveOwnerId != null && !effectiveOwnerId.isBlank()) {
                ownedFarms = farmRepository.findByOwnerIdIgnoreCaseOrderByIdAsc(effectiveOwnerId);
            }
        }

        Set<String> requestedFarmNames = new HashSet<>();
        if (farmNames != null && !farmNames.isBlank()) {
            for (String fn : farmNames.split(",")) {
                if (!fn.isBlank()) requestedFarmNames.add(fn.trim().toLowerCase(Locale.ROOT));
            }
        }

        List<Order> orders = orderRepository.findAllWithItemsOrderByCreatedAtDesc();
        if (orders == null || orders.isEmpty()) {
            orders = orderRepository.findAllByOrderByCreatedAtDesc();
        }
        List<Order> matchedOrders = new ArrayList<>();
        String distributorActor = ("DISTRIBUTOR".equals(effectiveViewer) && authentication != null && authentication.isAuthenticated())
                ? authentication.getName()
                : null;
        Map<String, List<String>> preloadedShipmentDistributors = Collections.emptyMap();
        if ("DISTRIBUTOR".equals(effectiveViewer) && distributorActor != null && shipmentRepository != null) {
            Map<String, List<String>> map = new HashMap<>();
            for (com.example.myfullstackapp.entity.Shipment s : shipmentRepository.findAllByOrderByCreatedAtDesc()) {
                if ("CANCELLED".equalsIgnoreCase(s.getStatus()) || s.getOrderCodes() == null
                        || s.getDistributorEmail() == null || s.getDistributorEmail().isBlank()) {
                    continue;
                }
                String shipDist = s.getDistributorEmail().trim();
                for (String rawCode : s.getOrderCodes().split(",")) {
                    String normalized = normalizeOrderCode(rawCode);
                    if (!normalized.isBlank()) {
                        map.computeIfAbsent(normalized, k -> new ArrayList<>()).add(shipDist);
                    }
                }
            }
            preloadedShipmentDistributors = map;
        }

        Map<String, String> productOwnerById = Collections.emptyMap();
        Map<String, String> productOwnerByName = Collections.emptyMap();
        if ("FARMER".equals(effectiveViewer) && effectiveOwnerId != null && !effectiveOwnerId.isBlank() && productRepository != null) {
            Map<String, String> idMap = new HashMap<>();
            Map<String, String> nameMap = new HashMap<>();
            for (com.example.myfullstackapp.entity.Product p : productRepository.findAll()) {
                if (p.getOwnerId() == null || p.getOwnerId().isBlank()) continue;
                String pOwner = p.getOwnerId().trim();
                if (p.getId() != null && !p.getId().isBlank()) {
                    idMap.put(p.getId().trim(), pOwner);
                }
                if (p.getName() != null && !p.getName().isBlank()) {
                    nameMap.putIfAbsent(p.getName().trim().toLowerCase(Locale.ROOT), pOwner);
                }
            }
            productOwnerById = idMap;
            productOwnerByName = nameMap;
        }

        for (Order order : orders) {
            if ("CUSTOMER".equals(effectiveViewer)) {
                if (customerEmail != null && !customerEmail.isBlank()) {
                    String orderEmail = order.getUserEmail();
                    if (orderEmail == null || !orderEmail.trim().equalsIgnoreCase(customerEmail.trim())) {
                        continue;
                    }
                }
            } else if ("DISTRIBUTOR".equals(effectiveViewer)) {
                boolean isAdmin = hasAuthority(authentication, "ROLE_ADMIN");
                if (!isAdmin && distributorActor != null
                        && !doesOrderBelongToDistributorFast(order, distributorActor, preloadedShipmentDistributors)) {
                    continue;
                }
            }

            String resolvedFarm = resolveFarmName(order);
            if ("FARMER".equals(effectiveViewer)) {
                if (effectiveOwnerId != null && !effectiveOwnerId.isBlank()) {
                    if (!doesOrderBelongToOwner(order, resolvedFarm, effectiveOwnerId, ownedFarms, allFarms, productOwnerById, productOwnerByName)) {
                        continue;
                    }
                } else if (!requestedFarmNames.isEmpty()) {
                    String lowerResolved = resolvedFarm.toLowerCase(Locale.ROOT);
                    boolean matchedAny = requestedFarmNames.stream().anyMatch(req -> lowerResolved.contains(req) || req.contains(lowerResolved));
                    if (!matchedAny) {
                        continue;
                    }
                }
            }

            if (farmName != null && !farmName.isBlank() && !resolvedFarm.toLowerCase(Locale.ROOT).contains(farmName.trim().toLowerCase(Locale.ROOT))) {
                continue;
            }

            boolean hasPending = "PENDING".equalsIgnoreCase(order.getRefundStatus());
            if ("DISPUTE".equalsIgnoreCase(status) && !hasPending) {
                continue;
            }
            matchedOrders.add(order);
        }

        List<String> orderCodes = matchedOrders.stream()
                .map(Order::getOrderCode)
                .filter(Objects::nonNull)
                .toList();

        Map<String, List<OrderMessage>> messagesByOrder = orderCodes.isEmpty()
                ? Collections.emptyMap()
                : orderMessageRepository.findByOrderCodeInOrderByCreatedAtAsc(orderCodes)
                        .stream()
                        .collect(Collectors.groupingBy(
                                m -> m.getOrderCode() != null ? m.getOrderCode().toUpperCase() : "",
                                LinkedHashMap::new,
                                Collectors.toList()
                        ));

        Map<String, String> userFullNameCache = new HashMap<>();
        List<User> allUsers = userRepository.findAll();
        if (allUsers != null && !allUsers.isEmpty()) {
            for (User u : allUsers) {
                if (u.getEmail() != null && !u.getEmail().isBlank() && u.getFullName() != null && !u.getFullName().isBlank()) {
                    userFullNameCache.putIfAbsent(u.getEmail().trim().toLowerCase(Locale.ROOT), u.getFullName().trim());
                }
            }
        } else {
            for (Order o : matchedOrders) {
                if (o.getUserEmail() != null && !o.getUserEmail().isBlank()) {
                    String lower = o.getUserEmail().trim().toLowerCase(Locale.ROOT);
                    userFullNameCache.computeIfAbsent(lower, key ->
                            userRepository.findByEmailIgnoreCase(key)
                                    .map(User::getFullName)
                                    .filter(n -> n != null && !n.isBlank())
                                    .map(String::trim)
                                    .orElse("")
                    );
                }
            }
        }

        List<ConversationSummary> summaries = new ArrayList<>(matchedOrders.size());

        for (Order order : matchedOrders) {
            String resolvedFarm = resolveFarmName(order);
            List<OrderMessage> allOrderMsgs = messagesByOrder.getOrDefault(
                    order.getOrderCode() != null ? order.getOrderCode().toUpperCase() : "",
                    Collections.emptyList()
            );
            boolean hasPending = "PENDING".equalsIgnoreCase(order.getRefundStatus());
            boolean escalated = Boolean.TRUE.equals(order.getAdminSupportRequested());

            if ("ADMIN".equals(effectiveViewer)) {
                List<OrderMessage> adminCustMsgs = filterByChannel(allOrderMsgs, "ADMIN");
                List<OrderMessage> adminFarmMsgs = filterByChannel(allOrderMsgs, "ADMIN_FARMER");
                List<OrderMessage> adminDelivMsgs = filterByChannel(allOrderMsgs, "ADMIN_DELIVERY");

                for (String adminChannel : List.of("ADMIN", "ADMIN_FARMER", "ADMIN_DELIVERY")) {
                    List<OrderMessage> visibleMsgs = switch (adminChannel) {
                        case "ADMIN_FARMER" -> adminFarmMsgs;
                        case "ADMIN_DELIVERY" -> adminDelivMsgs;
                        default -> adminCustMsgs;
                    };
                    boolean allowEmptyCustomerTicket = "ADMIN".equals(adminChannel)
                            && (escalated || order.getRefundStatus() != null)
                            && adminFarmMsgs.isEmpty()
                            && adminDelivMsgs.isEmpty();
                    if (visibleMsgs.isEmpty() && !allowEmptyCustomerTicket) {
                        continue;
                    }
                    if ("SUPPORT".equalsIgnoreCase(status) && !escalated && visibleMsgs.isEmpty()) {
                        continue;
                    }
                    boolean hasChatReport = visibleMsgs.stream().anyMatch(m -> "CHAT_REPORTED".equalsIgnoreCase(m.getMessageType()));
                    if ("REPORT".equalsIgnoreCase(status) && !hasChatReport) {
                        continue;
                    }

                    String reporterRole = "ADMIN_FARMER".equals(adminChannel)
                            ? "FARMER"
                            : ("ADMIN_DELIVERY".equals(adminChannel) ? "DISTRIBUTOR" : "CUSTOMER");
                    String productSummary = order.getItems() != null && !order.getItems().isEmpty()
                            ? order.getItems().stream().map(OrderItem::getName).collect(Collectors.joining(", "))
                            : "Nông sản VietGAP";
                    String lastMsgText = escalated
                            ? "Yêu cầu Hỗ trợ Tổng đài CSKH"
                            : "Chưa có tin nhắn mới";
                    LocalDateTime lastMsgTime = order.getAdminSupportRequestedAt() != null
                            ? order.getAdminSupportRequestedAt()
                            : order.getCreatedAt();
                    if (!visibleMsgs.isEmpty()) {
                        OrderMessage last = visibleMsgs.get(visibleMsgs.size() - 1);
                        lastMsgText = last.getMessage();
                        lastMsgTime = last.getCreatedAt();
                    }
                    long unread = visibleMsgs.stream()
                            .filter(m -> !m.isRead() && !"ADMIN".equalsIgnoreCase(m.getSenderRole()))
                            .count();

                    summaries.add(ConversationSummary.builder()
                            .orderCode(order.getOrderCode())
                            .customerName(resolveRealCustomerName(order))
                            .customerPhone(order.getReceiverPhone())
                            .customerEmail(order.getUserEmail())
                            .farmName(resolvedFarm)
                            .productSummary(productSummary)
                            .total(order.getTotal())
                            .orderStatus(order.getStatus())
                            .refundStatus(order.getRefundStatus())
                            .refundReason(order.getRefundReason())
                            .lastMessage(lastMsgText)
                            .lastMessageTime(lastMsgTime)
                            .messageCount(visibleMsgs.size())
                            .hasPendingDispute("ADMIN".equals(adminChannel) && hasPending)
                            .adminSupportRequested(escalated)
                            .adminSupportRequestedAt(order.getAdminSupportRequestedAt())
                            .unreadCount((int) unread)
                            .shipmentCode(order.getShipmentCode())
                            .driverName(order.getDriverName())
                            .driverPhone(order.getDriverPhone())
                            .channel(adminChannel)
                            .hasChatReport(hasChatReport)
                            .reporterRole(reporterRole)
                            .adminThreadActive(true)
                            .build());
                }
                continue;
            }

            List<OrderMessage> visibleMsgs;
            boolean hasChatReport = false;
            boolean adminThreadActive = false;
            String summaryChannel = "SHOP";
            if ("FARMER".equals(effectiveViewer)) {
                summaryChannel = "SHOP";
                List<OrderMessage> shopMsgs = filterByChannel(allOrderMsgs, "SHOP");
                List<OrderMessage> adminFarmerMsgs = filterByChannel(allOrderMsgs, "ADMIN_FARMER");
                hasChatReport = adminFarmerMsgs.stream().anyMatch(m -> "CHAT_REPORTED".equalsIgnoreCase(m.getMessageType()));
                adminThreadActive = !adminFarmerMsgs.isEmpty();
                visibleMsgs = shopMsgs;
                boolean activeOrder = order.getStatus() != null && Set.of("CONFIRMED", "PAID", "PREPARING", "PROCESSING", "SHIPPING", "DELIVERED", "COMPLETED").contains(order.getStatus().toUpperCase(Locale.ROOT));
                if (visibleMsgs.isEmpty() && !activeOrder && order.getRefundStatus() == null && !adminThreadActive) {
                    continue;
                }
            } else if ("DISTRIBUTOR".equals(effectiveViewer)) {
                summaryChannel = "DELIVERY";
                List<OrderMessage> deliveryMsgs = filterByChannel(allOrderMsgs, "DELIVERY");
                List<OrderMessage> adminDelivMsgs = filterByChannel(allOrderMsgs, "ADMIN_DELIVERY");
                hasChatReport = adminDelivMsgs.stream().anyMatch(m -> "CHAT_REPORTED".equalsIgnoreCase(m.getMessageType()));
                adminThreadActive = !adminDelivMsgs.isEmpty();
                visibleMsgs = deliveryMsgs;
                boolean activeOrder = order.getStatus() != null && Set.of("CONFIRMED", "PAID", "PROCESSING", "SHIPPING", "DELIVERED").contains(order.getStatus().toUpperCase(Locale.ROOT));
                if (visibleMsgs.isEmpty() && !activeOrder && !adminThreadActive) {
                    continue;
                }
            } else {
                // CUSTOMER: chỉ đọc kênh SHOP, DELIVERY, ADMIN (tuyệt đối không lộ ADMIN_FARMER / ADMIN_DELIVERY)
                List<OrderMessage> custAdminMsgs = filterByChannel(allOrderMsgs, "ADMIN");
                hasChatReport = custAdminMsgs.stream().anyMatch(m -> "CHAT_REPORTED".equalsIgnoreCase(m.getMessageType()));
                adminThreadActive = !custAdminMsgs.isEmpty() || escalated || order.getRefundStatus() != null;
                if (channel != null && !channel.isBlank()) {
                    String requestedCustChannel = normalizeChannel(channel);
                    summaryChannel = isAdminChannel(requestedCustChannel) ? "ADMIN" : requestedCustChannel;
                    visibleMsgs = filterByChannel(allOrderMsgs, summaryChannel);
                } else {
                    visibleMsgs = allOrderMsgs.stream()
                            .filter(m -> !"ADMIN_FARMER".equalsIgnoreCase(m.getChannel())
                                    && !"ADMIN_DELIVERY".equalsIgnoreCase(m.getChannel()))
                            .collect(Collectors.toList());
                    if (!visibleMsgs.isEmpty()) {
                        OrderMessage latestCustVisible = visibleMsgs.get(visibleMsgs.size() - 1);
                        summaryChannel = normalizeChannel(latestCustVisible.getChannel());
                        if (isAdminChannel(summaryChannel)) {
                            summaryChannel = "ADMIN";
                        }
                    }
                }
                if (visibleMsgs.isEmpty() && !hasPending && order.getRefundStatus() == null && !escalated) {
                    continue;
                }
            }

            if ("SUPPORT".equalsIgnoreCase(status) && !escalated) {
                continue;
            }

            String lastMsgText = escalated
                    ? "Khách hàng yêu cầu Hỗ trợ Tổng đài CSKH"
                    : "Chưa có tin nhắn mới";
            LocalDateTime lastMsgTime = order.getAdminSupportRequestedAt() != null
                    ? order.getAdminSupportRequestedAt()
                    : order.getCreatedAt();

            if (!visibleMsgs.isEmpty()) {
                OrderMessage last = visibleMsgs.get(visibleMsgs.size() - 1);
                lastMsgText = last.getMessage();
                lastMsgTime = last.getCreatedAt();
            }

            String productSummary = order.getItems() != null && !order.getItems().isEmpty()
                    ? order.getItems().stream().map(OrderItem::getName).collect(Collectors.joining(", "))
                    : "Nông sản VietGAP";

            long unread;
            if ("CUSTOMER".equals(effectiveViewer)) {
                unread = visibleMsgs.stream()
                        .filter(m -> !m.isRead() && !"CUSTOMER".equalsIgnoreCase(m.getSenderRole()))
                        .count();
            } else if ("FARMER".equals(effectiveViewer)) {
                unread = visibleMsgs.stream()
                        .filter(m -> !m.isRead() && !"FARMER".equalsIgnoreCase(m.getSenderRole()))
                        .count();
            } else {
                unread = visibleMsgs.stream()
                        .filter(m -> !m.isRead() && !"DISTRIBUTOR".equalsIgnoreCase(m.getSenderRole()))
                        .count();
            }

            String cachedCustomerName = null;
            if (order.getUserEmail() != null && !order.getUserEmail().isBlank()) {
                String cached = userFullNameCache.get(order.getUserEmail().trim().toLowerCase(Locale.ROOT));
                if (cached != null && !cached.isBlank()) {
                    cachedCustomerName = cached;
                }
            }
            if (cachedCustomerName == null) {
                cachedCustomerName = (order.getReceiverName() != null && !order.getReceiverName().isBlank())
                        ? order.getReceiverName().trim()
                        : "Khách hàng";
            }

            summaries.add(ConversationSummary.builder()
                    .orderCode(order.getOrderCode())
                    .customerName(cachedCustomerName)
                    .customerPhone(order.getReceiverPhone())
                    .customerEmail(order.getUserEmail())
                    .farmName(resolvedFarm)
                    .productSummary(productSummary)
                    .total(order.getTotal())
                    .orderStatus(order.getStatus())
                    .refundStatus(order.getRefundStatus())
                    .refundReason(order.getRefundReason())
                    .lastMessage(lastMsgText)
                    .lastMessageTime(lastMsgTime)
                    .messageCount(visibleMsgs.size())
                    .hasPendingDispute(hasPending)
                    .adminSupportRequested(escalated)
                    .adminSupportRequestedAt(order.getAdminSupportRequestedAt())
                    .unreadCount((int) unread)
                    .shipmentCode(order.getShipmentCode())
                    .driverName(order.getDriverName())
                    .driverPhone(order.getDriverPhone())
                    .channel(summaryChannel)
                    .hasChatReport(hasChatReport)
                    .adminThreadActive(adminThreadActive)
                    .build());
        }

        // Ưu tiên đơn đang có khiếu nại PENDING hoặc báo cáo chat mới lên đầu, sau đó sắp xếp theo thời gian mới nhất
        summaries.sort((a, b) -> {
            if (a.isHasPendingDispute() && !b.isHasPendingDispute()) return -1;
            if (!a.isHasPendingDispute() && b.isHasPendingDispute()) return 1;
            if (a.isHasChatReport() && !b.isHasChatReport()) return -1;
            if (!a.isHasChatReport() && b.isHasChatReport()) return 1;
            if (a.getLastMessageTime() == null) return 1;
            if (b.getLastMessageTime() == null) return -1;
            return b.getLastMessageTime().compareTo(a.getLastMessageTime());
        });

        return ApiResponse.ok("Lấy danh sách hộp thư thành công", summaries);
    }

    @MessageMapping("/orders/{orderCode}/typing")
    @SendTo("/topic/orders/{orderCode}/typing")
    public Map<String, Object> broadcastTyping(
            @DestinationVariable String orderCode,
            Map<String, Object> payload
    ) {
        return payload;
    }

    private void broadcastOrderMessage(String cleanCode, OrderMessage msg) {
        try {
            messagingTemplate.convertAndSend("/topic/orders/" + cleanCode + "/messages", msg);
        } catch (Exception e) {
            log.warn("WebSocket broadcast failed for order {}: {}", cleanCode, e.getMessage());
        }
    }

    private void broadcastAdminInboxEvent(String cleanCode, String eventType, String customerName) {
        try {
            Map<String, Object> event = new LinkedHashMap<>();
            event.put("orderCode", cleanCode);
            event.put("type", eventType);
            event.put("customerName", customerName);
            event.put("timestamp", LocalDateTime.now().toString());
            messagingTemplate.convertAndSend("/topic/admin/inbox", event);
        } catch (Exception e) {
            log.warn("Admin inbox WebSocket broadcast failed for order {}: {}", cleanCode, e.getMessage());
        }
    }

    private String resolveRealCustomerName(Order order) {
        if (order.getUserEmail() != null && !order.getUserEmail().isBlank()) {
            Optional<User> userOpt = userRepository.findByEmailIgnoreCase(order.getUserEmail().trim());
            if (userOpt.isPresent() && userOpt.get().getFullName() != null && !userOpt.get().getFullName().isBlank()) {
                return userOpt.get().getFullName().trim();
            }
        }
        if (order.getReceiverName() != null && !order.getReceiverName().isBlank()) {
            return order.getReceiverName().trim();
        }
        return "Khách hàng";
    }

    private static final String ADMIN_SUPPORT_DISPLAY_NAME = "CSKH AgriTrace";

    private String findAuthenticatedUserFullName(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()
                || authentication.getName() == null || "anonymousUser".equalsIgnoreCase(authentication.getName())) {
            return null;
        }
        return userRepository.findByEmailIgnoreCase(authentication.getName().trim())
                .map(User::getFullName)
                .filter(name -> name != null && !name.isBlank())
                .map(String::trim)
                .orElse(null);
    }

    /**
     * Chuẩn hóa tên hiển thị đúng nghiệp vụ sàn:
     * - ADMIN: hiển thị thương hiệu CSKH AgriTrace (không lộ tên riêng nhân viên).
     * - FARMER: hiển thị tên Nông trại / Shop (không lộ tên tài khoản cá nhân).
     * - DISTRIBUTOR: ưu tiên tên Tài xế được phân công trên đơn hàng.
     * - CUSTOMER: tên thật của khách hàng hoặc tên người nhận đơn.
     */
    private String resolveSenderDisplayName(
            String role,
            String requestedName,
            Order order,
            Authentication authentication,
            String farmName
    ) {
        if ("ADMIN".equalsIgnoreCase(role)) {
            return ADMIN_SUPPORT_DISPLAY_NAME;
        }
        if ("FARMER".equalsIgnoreCase(role)) {
            if (farmName != null && !farmName.isBlank()) {
                return farmName.trim();
            }
            if (requestedName != null && !requestedName.isBlank()) {
                return requestedName.trim();
            }
            return "Nhà vườn AgriTrace";
        }
        if ("DISTRIBUTOR".equalsIgnoreCase(role)) {
            if (order.getDriverName() != null && !order.getDriverName().isBlank()) {
                return order.getDriverName().trim();
            }
            if (requestedName != null && !requestedName.isBlank()) {
                return requestedName.trim();
            }
            String authFullName = findAuthenticatedUserFullName(authentication);
            return authFullName != null ? authFullName : "Đơn vị vận chuyển AgriCold";
        }
        String authFullName = findAuthenticatedUserFullName(authentication);
        if (authFullName != null) {
            return authFullName;
        }
        if (requestedName != null && !requestedName.isBlank()) {
            return requestedName.trim();
        }
        return resolveRealCustomerName(order);
    }

    private String resolveEffectiveViewerRole(String requestedRole, Authentication authentication) {
        if (authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equalsIgnoreCase(authentication.getName())) {
            boolean hasAdmin = hasAuthority(authentication, "ROLE_ADMIN");
            boolean isStrictFarmer = ownershipResolver.isStrictFarmerSession(authentication);
            boolean hasDistributor = hasAuthority(authentication, "ROLE_DISTRIBUTOR");
            if (isStrictFarmer) return "FARMER";
            if (hasDistributor && !hasAdmin) return "DISTRIBUTOR";
            if (hasAdmin) {
                if (requestedRole != null && !requestedRole.isBlank()) {
                    return requestedRole.trim().toUpperCase(Locale.ROOT);
                }
                return "ADMIN";
            }
            return "CUSTOMER";
        }
        if (requestedRole == null || requestedRole.isBlank()) {
            return null;
        }
        String norm = requestedRole.trim().toUpperCase(Locale.ROOT);
        if ("CUSTOMER".equals(norm) || "FARMER".equals(norm) || "ADMIN".equals(norm) || "DISTRIBUTOR".equals(norm)) {
            return norm;
        }
        return null;
    }

    private boolean hasAuthority(Authentication auth, String authority) {
        return auth != null && auth.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .anyMatch(authority::equals);
    }

    private boolean doesOrderBelongToDistributorFast(
            Order order,
            String distributorEmail,
            Map<String, List<String>> preloadedShipmentDistributors
    ) {
        if (order == null || distributorEmail == null || distributorEmail.isBlank()) {
            return false;
        }
        String cleanEmail = distributorEmail.trim();
        if (order.getDistributorEmail() != null && !order.getDistributorEmail().isBlank()) {
            return order.getDistributorEmail().trim().equalsIgnoreCase(cleanEmail);
        }
        if (order.getOrderCode() != null) {
            List<String> assigned = preloadedShipmentDistributors.get(normalizeOrderCode(order.getOrderCode()));
            if (assigned != null && !assigned.isEmpty()) {
                return assigned.stream().anyMatch(e -> e.equalsIgnoreCase(cleanEmail));
            }
        }
        return true;
    }

    private boolean doesOrderBelongToDistributor(Order order, String distributorEmail) {
        if (order == null || distributorEmail == null || distributorEmail.isBlank()) {
            return false;
        }
        String cleanEmail = distributorEmail.trim();
        if (order.getDistributorEmail() != null && !order.getDistributorEmail().isBlank()) {
            if (order.getDistributorEmail().trim().equalsIgnoreCase(cleanEmail)) {
                return true;
            }
        }
        if (shipmentRepository == null || order.getOrderCode() == null) {
            return order.getDistributorEmail() == null || order.getDistributorEmail().isBlank();
        }
        String cleanCode = normalizeOrderCode(order.getOrderCode());
        for (com.example.myfullstackapp.entity.Shipment s : shipmentRepository.findAllByOrderByCreatedAtDesc()) {
            if ("CANCELLED".equalsIgnoreCase(s.getStatus()) || s.getOrderCodes() == null) continue;
            boolean matchesOrder = Arrays.stream(s.getOrderCodes().split(","))
                    .map(OrderMessageController::normalizeOrderCode)
                    .anyMatch(cleanCode::equals);
            if (matchesOrder && s.getDistributorEmail() != null && s.getDistributorEmail().trim().equalsIgnoreCase(cleanEmail)) {
                return true;
            }
        }
        return order.getDistributorEmail() == null || order.getDistributorEmail().isBlank();
    }

    private void notifyAssignedDistributorOfMessage(Order order, String cleanCode, String messageText) {
        if (distributorNotificationService == null || order == null) return;
        String distributorEmail = order.getDistributorEmail();
        String refCode = order.getShipmentCode() != null && !order.getShipmentCode().isBlank() ? order.getShipmentCode() : cleanCode;
        if ((distributorEmail == null || distributorEmail.isBlank()) && shipmentRepository != null) {
            for (com.example.myfullstackapp.entity.Shipment s : shipmentRepository.findAllByOrderByCreatedAtDesc()) {
                if ("CANCELLED".equalsIgnoreCase(s.getStatus()) || s.getOrderCodes() == null) continue;
                boolean matchesOrder = Arrays.stream(s.getOrderCodes().split(","))
                        .map(OrderMessageController::normalizeOrderCode)
                        .anyMatch(cleanCode::equals);
                if (matchesOrder && s.getDistributorEmail() != null && !s.getDistributorEmail().isBlank()) {
                    distributorEmail = s.getDistributorEmail();
                    refCode = s.getShipmentCode();
                    break;
                }
            }
        }
        if (distributorEmail == null || distributorEmail.isBlank()) return;
        String preview = messageText != null && messageText.length() > 140 ? messageText.substring(0, 137) + "..." : (messageText == null ? "" : messageText);
        distributorNotificationService.notifyDistributor(
                distributorEmail,
                com.example.myfullstackapp.entity.DistributorNotificationType.NEW_MESSAGE,
                "Khách hàng nhắn tin về đơn #" + cleanCode,
                "Khách (" + resolveRealCustomerName(order) + "): " + preview,
                refCode
        );
    }

    private boolean doesOrderBelongToOwner(
            Order order,
            String resolvedFarm,
            String effectiveOwnerId,
            List<Farm> ownedFarms,
            List<Farm> allFarms
    ) {
        return doesOrderBelongToOwner(order, resolvedFarm, effectiveOwnerId, ownedFarms, allFarms, null, null);
    }

    private boolean doesOrderBelongToOwner(
            Order order,
            String resolvedFarm,
            String effectiveOwnerId,
            List<Farm> ownedFarms,
            List<Farm> allFarms,
            Map<String, String> productOwnerById,
            Map<String, String> productOwnerByName
    ) {
        // 0. Khớp trực tiếp theo chủ sở hữu sản phẩm (Product.ownerId) trong đơn hàng
        if (order.getItems() != null && !order.getItems().isEmpty()) {
            boolean foundExplicitById = false;
            for (OrderItem item : order.getItems()) {
                String itemOwner = null;
                if (item.getProductId() != null && !item.getProductId().isBlank()) {
                    String pid = item.getProductId().trim();
                    if (productOwnerById != null) {
                        itemOwner = productOwnerById.get(pid);
                    } else if (productRepository != null) {
                        itemOwner = productRepository.findById(pid)
                                .map(com.example.myfullstackapp.entity.Product::getOwnerId)
                                .orElse(null);
                    }
                    if (itemOwner != null && !itemOwner.isBlank()) {
                        foundExplicitById = true;
                        if (effectiveOwnerId.equalsIgnoreCase(itemOwner.trim())) {
                            return true;
                        }
                    }
                }
                if ((itemOwner == null || itemOwner.isBlank()) && productOwnerByName != null && item.getName() != null && !item.getName().isBlank()) {
                    String byNameOwner = productOwnerByName.get(item.getName().trim().toLowerCase(Locale.ROOT));
                    if (byNameOwner != null && !byNameOwner.isBlank() && effectiveOwnerId.equalsIgnoreCase(byNameOwner.trim())) {
                        return true;
                    }
                }
            }
            if (foundExplicitById) {
                return false;
            }
        }

        String lowerResolved = resolvedFarm.toLowerCase(Locale.ROOT);
        String lotCode = order.getLotCode() != null ? order.getLotCode().toLowerCase(Locale.ROOT) : "";

        // 1. Khớp trực tiếp theo trang trại của chủ vườn trong DB
        for (Farm owned : ownedFarms) {
            String ownedName = owned.getName() != null ? owned.getName().trim().toLowerCase(Locale.ROOT) : "";
            String ownedCode = owned.getCode() != null ? owned.getCode().trim().toLowerCase(Locale.ROOT) : "";
            if (!ownedName.isBlank() && (lowerResolved.contains(ownedName) || ownedName.contains(lowerResolved))) {
                return true;
            }
            if (!ownedCode.isBlank() && !lotCode.isBlank() && lotCode.contains(ownedCode)) {
                return true;
            }
        }

        // 2. Nếu tên/mã lô khớp rõ ràng với trang trại của chủ khác trong DB thì loại trừ
        for (Farm f : allFarms) {
            if (f.getOwnerId() != null && f.getOwnerId().equalsIgnoreCase(effectiveOwnerId)) {
                continue;
            }
            String otherName = f.getName() != null ? f.getName().trim().toLowerCase(Locale.ROOT) : "";
            String otherCode = f.getCode() != null ? f.getCode().trim().toLowerCase(Locale.ROOT) : "";
            if ((!otherName.isBlank() && (lowerResolved.contains(otherName) || otherName.contains(lowerResolved)))
                    || (!otherCode.isBlank() && !lotCode.isBlank() && lotCode.contains(otherCode))) {
                return false;
            }
        }

        // 3. Fallback phân vùng theo tên trang trại / mã lô của đơn hàng
        String inferred = ownershipResolver.inferOwnerIdFromFarm(resolvedFarm + " " + lotCode);
        return effectiveOwnerId.equalsIgnoreCase(inferred);
    }

    private String resolveEffectiveSenderRole(String requestedRole, Authentication authentication) {
        if (authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equalsIgnoreCase(authentication.getName())) {
            boolean hasAdmin = hasAuthority(authentication, "ROLE_ADMIN");
            boolean isStrictFarmer = ownershipResolver.isStrictFarmerSession(authentication);
            boolean hasDistributor = hasAuthority(authentication, "ROLE_DISTRIBUTOR");
            if (hasAdmin) {
                return requestedRole != null && !requestedRole.isBlank()
                        ? requestedRole.trim().toUpperCase(Locale.ROOT)
                        : "ADMIN";
            }
            if (isStrictFarmer) return "FARMER";
            if (hasDistributor) return "DISTRIBUTOR";
        }
        String norm = requestedRole == null ? "" : requestedRole.trim().toUpperCase(Locale.ROOT);
        if ("FARMER".equals(norm) || "DISTRIBUTOR".equals(norm) || "ADMIN".equals(norm)) {
            return norm;
        }
        return "CUSTOMER";
    }

    private void assertChannelAccess(
            Order order,
            String targetChannel,
            String effectiveRole,
            Authentication authentication
    ) {
        if (hasAuthority(authentication, "ROLE_ADMIN")) {
            return;
        }
        String role = effectiveRole != null ? effectiveRole.trim().toUpperCase(Locale.ROOT) : "CUSTOMER";
        boolean isStrictFarmer = ownershipResolver.isStrictFarmerSession(authentication);
        boolean hasDistributor = hasAuthority(authentication, "ROLE_DISTRIBUTOR");
        if (isStrictFarmer) role = "FARMER";
        else if (hasDistributor) role = "DISTRIBUTOR";

        if ("ADMIN_FARMER".equals(targetChannel)) {
            if (!"FARMER".equals(role) && !"ADMIN".equals(role)) {
                throw new org.springframework.security.access.AccessDeniedException("Kênh này chỉ dành riêng cho Nhà vườn và Quản trị viên.");
            }
        } else if ("ADMIN_DELIVERY".equals(targetChannel)) {
            if (!"DISTRIBUTOR".equals(role) && !"ADMIN".equals(role)) {
                throw new org.springframework.security.access.AccessDeniedException("Kênh này chỉ dành riêng cho Đơn vị giao hàng và Quản trị viên.");
            }
        } else if ("ADMIN".equals(targetChannel)) {
            if (!"CUSTOMER".equals(role) && !"ADMIN".equals(role)) {
                throw new org.springframework.security.access.AccessDeniedException("Kênh này chỉ dành riêng cho Khách hàng và Quản trị viên.");
            }
        } else if ("SHOP".equals(targetChannel)) {
            if (!"CUSTOMER".equals(role) && !"FARMER".equals(role) && !"ADMIN".equals(role)) {
                throw new org.springframework.security.access.AccessDeniedException("Kênh này chỉ dành riêng cho Khách hàng và Nhà vườn.");
            }
        } else if ("DELIVERY".equals(targetChannel)) {
            if (!"CUSTOMER".equals(role) && !"DISTRIBUTOR".equals(role) && !"ADMIN".equals(role)) {
                throw new org.springframework.security.access.AccessDeniedException("Kênh này chỉ dành riêng cho Khách hàng và Đơn vị giao hàng.");
            }
        }

        if ("DISTRIBUTOR".equals(role) && authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equalsIgnoreCase(authentication.getName())
                && !doesOrderBelongToDistributor(order, authentication.getName())) {
            throw new org.springframework.security.access.AccessDeniedException("Bạn không phụ trách đơn hàng #" + order.getOrderCode());
        }
        if ("FARMER".equals(role) && isStrictFarmer) {
            String ownerId = ownershipResolver.resolveAuthenticatedOwnerId(authentication).orElse(null);
            if (ownerId != null && !ownerId.isBlank()) {
                List<Farm> ownedFarms = farmRepository.findByOwnerIdIgnoreCaseOrderByIdAsc(ownerId);
                List<Farm> allFarms = farmRepository.findAllByOrderByIdAsc();
                if (!doesOrderBelongToOwner(order, resolveFarmName(order), ownerId, ownedFarms, allFarms)) {
                    throw new org.springframework.security.access.AccessDeniedException("Đơn hàng #" + order.getOrderCode() + " không thuộc trang trại của bạn.");
                }
            }
        }
        if ("CUSTOMER".equals(role) && authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equalsIgnoreCase(authentication.getName())) {
            String orderEmail = order.getUserEmail();
            if (orderEmail != null && !orderEmail.isBlank()
                    && !orderEmail.trim().equalsIgnoreCase(authentication.getName().trim())) {
                throw new org.springframework.security.access.AccessDeniedException("Bạn chỉ có thể xem hội thoại của đơn hàng do mình đặt.");
            }
        }
    }

    private static boolean isAdminChannel(String channel) {
        return "ADMIN".equalsIgnoreCase(channel)
                || "ADMIN_FARMER".equalsIgnoreCase(channel)
                || "ADMIN_DELIVERY".equalsIgnoreCase(channel);
    }

    private static String resolveAdminChannelForRole(String role) {
        if ("FARMER".equalsIgnoreCase(role)) return "ADMIN_FARMER";
        if ("DISTRIBUTOR".equalsIgnoreCase(role)) return "ADMIN_DELIVERY";
        return "ADMIN";
    }

    private static List<OrderMessage> filterByChannel(List<OrderMessage> messages, String targetChannel) {
        if ("ADMIN".equalsIgnoreCase(targetChannel)) {
            return messages.stream()
                    .filter(m -> "ADMIN".equalsIgnoreCase(m.getChannel())
                            || (m.getChannel() == null && "ADMIN".equalsIgnoreCase(m.getSenderRole())))
                    .collect(Collectors.toList());
        }
        if ("ADMIN_FARMER".equalsIgnoreCase(targetChannel)) {
            return messages.stream()
                    .filter(m -> "ADMIN_FARMER".equalsIgnoreCase(m.getChannel()))
                    .collect(Collectors.toList());
        }
        if ("ADMIN_DELIVERY".equalsIgnoreCase(targetChannel)) {
            return messages.stream()
                    .filter(m -> "ADMIN_DELIVERY".equalsIgnoreCase(m.getChannel()))
                    .collect(Collectors.toList());
        }
        if ("DELIVERY".equalsIgnoreCase(targetChannel)) {
            return messages.stream()
                    .filter(m -> "DELIVERY".equalsIgnoreCase(m.getChannel())
                            || (m.getChannel() == null && "DISTRIBUTOR".equalsIgnoreCase(m.getSenderRole())))
                    .collect(Collectors.toList());
        }
        return messages.stream()
                .filter(m -> !"ADMIN".equalsIgnoreCase(m.getChannel())
                        && !"ADMIN_FARMER".equalsIgnoreCase(m.getChannel())
                        && !"ADMIN_DELIVERY".equalsIgnoreCase(m.getChannel())
                        && !"DELIVERY".equalsIgnoreCase(m.getChannel())
                        && !(m.getChannel() == null && ("ADMIN".equalsIgnoreCase(m.getSenderRole()) || "DISTRIBUTOR".equalsIgnoreCase(m.getSenderRole()))))
                .collect(Collectors.toList());
    }

    private static String normalizeOrderCode(String orderCode) {
        return orderCode == null ? "" : orderCode.replace("#", "").trim().toUpperCase(Locale.ROOT);
    }

    private static String normalizeChannel(String channel) {
        if (channel == null) return "SHOP";
        String upper = channel.trim().toUpperCase(Locale.ROOT);
        if ("ADMIN".equals(upper) || "ADMIN_FARMER".equals(upper) || "ADMIN_DELIVERY".equals(upper) || "DELIVERY".equals(upper)) {
            return upper;
        }
        return "SHOP";
    }

    private static String resolveFarmName(Order order) {
        if (order.getItems() != null && !order.getItems().isEmpty()) {
            for (OrderItem it : order.getItems()) {
                if (it.getOrigin() != null && !it.getOrigin().isBlank()) {
                    return it.getOrigin().trim();
                }
            }
        }
        if (order.getLotCode() != null && order.getLotCode().contains("MC")) {
            return "Hợp Tác Xã Nông Sản Mộc Châu";
        }
        return "Nông Trại Xanh Thủy Canh Đà Lạt";
    }
}
