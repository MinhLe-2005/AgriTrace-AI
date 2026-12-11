package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.CreateDistributorChatMessageRequest;
import com.example.myfullstackapp.dto.distributor.DistributorChatInboxResponse;
import com.example.myfullstackapp.dto.distributor.DistributorChatMessageResponse;
import com.example.myfullstackapp.dto.distributor.DistributorChatTypingResponse;
import com.example.myfullstackapp.dto.distributor.MarkDistributorChatMessagesReadRequest;
import com.example.myfullstackapp.entity.DistributorMessageSenderRole;
import com.example.myfullstackapp.entity.DistributorNotificationType;
import com.example.myfullstackapp.entity.DistributorShipmentMessage;
import com.example.myfullstackapp.entity.DistributorShipmentMessageRead;
import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.event.DistributorShipmentMessageCreated;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.DistributorShipmentMessageRepository;
import com.example.myfullstackapp.repository.DistributorShipmentMessageReadRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.time.Instant;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Authorization and persistence for the shipment-specific Admin ↔ Distributor thread. */
@Service
@RequiredArgsConstructor
@Slf4j
public class DistributorShipmentChatService {
    private final ShipmentRepository shipmentRepository;
    private final DistributorShipmentMessageRepository messageRepository;
    private final DistributorShipmentMessageReadRepository messageReadRepository;
    private final UserRepository userRepository;
    private final DistributorNotificationService notificationService;
    private final ApplicationEventPublisher events;
    private final DistributorShipmentChatRateLimiter rateLimiter;

    @Transactional
    public List<DistributorChatMessageResponse> history(String shipmentCode, String actorEmail, boolean isAdmin) {
        Shipment shipment = assertCanAccess(shipmentCode, actorEmail, isAdmin);
        String actor = normalize(actorEmail);
        List<DistributorShipmentMessage> messages = messageRepository
                .findByShipmentCodeIgnoreCaseOrderBySentAtAsc(shipment.getShipmentCode());
        Set<UUID> readMessageIds = markIncomingMessagesRead(messages, actor, Set.of());
        return messages.stream().map(message -> toResponse(message, actor, readMessageIds)).toList();
    }

    private static final String ADMIN_COORDINATOR_DISPLAY_NAME = "Điều phối viên AgriTrace";

    private String resolveSenderDisplayName(Shipment shipment, User sender, boolean isAdmin) {
        if (isAdmin) {
            return ADMIN_COORDINATOR_DISPLAY_NAME;
        }
        String driverName = shipment.getDriverName();
        if (driverName != null && !driverName.isBlank()) {
            return driverName.trim();
        }
        return sender.getFullName();
    }

    @Transactional(readOnly = true)
    public List<DistributorChatInboxResponse> inbox(String actorEmail, boolean isAdmin, String query, boolean unreadOnly) {
        String actor = normalize(actorEmail);
        List<Shipment> shipments = isAdmin
                ? shipmentRepository.findAssignedShipmentsOrderByCreatedAtDesc()
                : shipmentRepository.findByDistributorEmailIgnoreCaseOrderByCreatedAtDesc(actor);
        String normalizedQuery = normalize(query);
        List<Shipment> matchingShipments = shipments.stream()
                .filter(shipment -> normalizedQuery.isEmpty() || matchesSearch(shipment, normalizedQuery))
                .toList();
        if (matchingShipments.isEmpty()) return List.of();

        Set<String> shipmentCodes = matchingShipments.stream()
                .map(Shipment::getShipmentCode)
                .map(this::normalize)
                .collect(Collectors.toSet());
        Map<String, DistributorShipmentMessage> latestByShipment = messageRepository
                .findNewestFirstByShipmentCodes(shipmentCodes).stream()
                .collect(Collectors.toMap(message -> normalize(message.getShipmentCode()), Function.identity(), (first, ignored) -> first));
        Map<String, Long> unreadByShipment = messageReadRepository.countUnreadByShipmentCodes(actor, shipmentCodes).stream()
                .collect(Collectors.toMap(item -> normalize(item.getShipmentCode()), DistributorShipmentMessageReadRepository.ShipmentUnreadCount::getUnreadCount));

        List<DistributorChatInboxResponse> conversations = new ArrayList<>();
        for (Shipment shipment : matchingShipments) {
            String code = normalize(shipment.getShipmentCode());
            long unreadCount = unreadByShipment.getOrDefault(code, 0L);
            if (unreadOnly && unreadCount == 0) continue;
            DistributorShipmentMessage latest = latestByShipment.get(code);
            conversations.add(new DistributorChatInboxResponse(
                    shipment.getShipmentCode(), shipment.getOrderCodes(), shipment.getStatus(),
                    counterpartName(shipment, isAdmin), route(shipment),
                    latest == null ? null : latest.getContent(), latest == null ? null : latest.getSentAt(), unreadCount));
        }
        conversations.sort(Comparator
                .comparing(DistributorChatInboxResponse::lastMessageTime, Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(DistributorChatInboxResponse::shipmentCode, String.CASE_INSENSITIVE_ORDER));
        return List.copyOf(conversations);
    }

    @Transactional
    public long markRead(String shipmentCode, MarkDistributorChatMessagesReadRequest request,
                         String actorEmail, boolean isAdmin) {
        Shipment shipment = assertCanAccess(shipmentCode, actorEmail, isAdmin);
        String actor = normalize(actorEmail);
        Set<UUID> requestedIds = request == null || request.messageIds() == null
                ? Set.of()
                : request.messageIds().stream().filter(java.util.Objects::nonNull).collect(Collectors.toSet());
        List<DistributorShipmentMessage> messages = messageRepository
                .findByShipmentCodeIgnoreCaseOrderBySentAtAsc(shipment.getShipmentCode());
        return markIncomingMessagesRead(messages, actor, requestedIds).size();
    }

    @Transactional
    public DistributorChatMessageResponse send(String shipmentCode, CreateDistributorChatMessageRequest request,
                                                String actorEmail, boolean isAdmin) {
        Shipment shipment = assertCanAccess(shipmentCode, actorEmail, isAdmin);
        String actor = normalize(actorEmail);
        User sender = userRepository.findByEmailIgnoreCase(actor)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản gửi tin nhắn"));
        String content = request.content().trim();
        if (request.clientMessageId() != null) {
            DistributorShipmentMessage existing = messageRepository
                    .findBySenderEmailAndClientMessageId(actor, request.clientMessageId())
                    .orElse(null);
            if (existing != null) {
                if (!normalize(existing.getShipmentCode()).equals(normalize(shipment.getShipmentCode()))) {
                    throw new IllegalArgumentException("clientMessageId đã được dùng cho chuyến khác");
                }
                log.info("distributor_chat_duplicate_suppressed actor={} shipment={} clientMessageId={}",
                        actor, shipment.getShipmentCode(), request.clientMessageId());
                return toResponse(existing, actor, Set.of());
            }
        }
        rateLimiter.check(actor);
        DistributorMessageSenderRole senderRole = isAdmin
                ? DistributorMessageSenderRole.ADMIN
                : DistributorMessageSenderRole.DISTRIBUTOR;
        String senderDisplayName = resolveSenderDisplayName(shipment, sender, isAdmin);
        DistributorShipmentMessage saved = messageRepository.save(DistributorShipmentMessage.builder()
                .shipmentCode(shipment.getShipmentCode())
                .senderId(sender.getId())
                .senderEmail(normalize(sender.getEmail()))
                .senderName(senderDisplayName)
                .senderRole(senderRole)
                .content(content)
                .clientMessageId(request.clientMessageId())
                .build());

        List<String> recipients = recipientEmails(shipment, isAdmin, true);
        messageReadRepository.saveAll(recipients.stream()
                .map(recipient -> DistributorShipmentMessageRead.unread(saved, recipient))
                .toList());
        String notificationContent = "Chuyến " + shipment.getShipmentCode() + ": " + preview(content);
        if (isAdmin) {
            notificationService.notifyDistributor(shipment.getDistributorEmail(), DistributorNotificationType.NEW_MESSAGE,
                    "Admin vừa nhắn tin", notificationContent, shipment.getShipmentCode());
        } else {
            notificationService.notifyAdmins(DistributorNotificationType.NEW_MESSAGE,
                    "Distributor vừa nhắn tin", notificationContent, shipment.getShipmentCode());
            notificationService.notifyWarehouseStaff(DistributorNotificationType.NEW_MESSAGE,
                    "Distributor vừa nhắn tin", notificationContent, shipment.getShipmentCode());
        }
        DistributorChatMessageResponse response = toResponse(saved, actor, Set.of());
        events.publishEvent(new DistributorShipmentMessageCreated(response, recipients));
        log.info("distributor_chat_message_persisted actor={} shipment={} messageId={}", actor, shipment.getShipmentCode(), saved.getId());
        return response;
    }

    /**
     * Called after a database uniqueness race has rolled back the first send
     * transaction. It must run in a fresh read-only transaction, not inside the
     * transaction that raised DataIntegrityViolationException.
     */
    @Transactional(readOnly = true)
    public DistributorChatMessageResponse findExistingByClientMessageId(String shipmentCode, UUID clientMessageId,
                                                                          String actorEmail, boolean isAdmin) {
        if (clientMessageId == null) return null;
        Shipment shipment = assertCanAccess(shipmentCode, actorEmail, isAdmin);
        String actor = normalize(actorEmail);
        DistributorShipmentMessage existing = messageRepository
                .findBySenderEmailAndClientMessageId(actor, clientMessageId)
                .orElse(null);
        if (existing == null) return null;
        if (!normalize(existing.getShipmentCode()).equals(normalize(shipment.getShipmentCode()))) {
            throw new IllegalArgumentException("clientMessageId đã được dùng cho chuyến khác");
        }
        log.info("distributor_chat_duplicate_resolved actor={} shipment={} clientMessageId={}",
                actor, shipment.getShipmentCode(), clientMessageId);
        return toResponse(existing, actor, Set.of());
    }

    /**
     * Builds a private, in-memory typing fan-out after applying exactly the
     * same shipment authorization as a persisted chat message. No typing data
     * is saved to the database or treated as user presence.
     */
    @Transactional(readOnly = true)
    public TypingDispatch typingDispatch(String shipmentCode, String actorEmail, boolean isAdmin, boolean isTyping) {
        Shipment shipment = assertCanAccess(shipmentCode, actorEmail, isAdmin);
        String actor = normalize(actorEmail);
        User sender = userRepository.findByEmailIgnoreCase(actor)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản gửi tín hiệu gõ tin"));
        DistributorMessageSenderRole senderRole = isAdmin
                ? DistributorMessageSenderRole.ADMIN
                : DistributorMessageSenderRole.DISTRIBUTOR;
        return new TypingDispatch(
                new DistributorChatTypingResponse(shipment.getShipmentCode(), actor, resolveSenderDisplayName(shipment, sender, isAdmin),
                        senderRole.name(), isTyping),
                recipientEmails(shipment, isAdmin, false));
    }

    public record TypingDispatch(DistributorChatTypingResponse signal, List<String> recipientEmails) { }

    private Shipment assertCanAccess(String shipmentCode, String actorEmail, boolean isAdmin) {
        String normalizedShipmentCode = shipmentCode == null ? "" : shipmentCode.trim();
        String actor = normalize(actorEmail);
        Shipment shipment = shipmentRepository.findByShipmentCodeIgnoreCase(normalizedShipmentCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy chuyến vận chuyển"));
        String assignedDistributor = normalize(shipment.getDistributorEmail());
        // Never disclose that an unassigned shipment exists to an unrelated distributor.
        if (!isAdmin && (assignedDistributor.isEmpty() || !actor.equals(assignedDistributor))) {
            log.warn("distributor_chat_access_denied actor={} shipment={} reason=not_assigned", actor, shipment.getShipmentCode());
            throw new AccessDeniedException("Bạn không có quyền truy cập trao đổi của chuyến này");
        }
        if (assignedDistributor.isEmpty()) {
            log.warn("distributor_chat_access_denied actor={} shipment={} reason=unassigned", actor, shipment.getShipmentCode());
            throw new ConflictException("Chuyến vận chuyển chưa được gán Distributor");
        }
        return shipment;
    }

    private List<String> recipientEmails(Shipment shipment, boolean senderIsAdmin, boolean lockAdminRecipients) {
        if (senderIsAdmin) return List.of(normalize(shipment.getDistributorEmail()));
        Set<String> staffEmails = new LinkedHashSet<>();
        List<User> admins = lockAdminRecipients
                ? userRepository.findActiveUsersWithRoleForUpdate(RoleName.ADMIN)
                : userRepository.findActiveUsersWithRole(RoleName.ADMIN);
        admins.forEach(admin -> staffEmails.add(normalize(admin.getEmail())));
        List<User> warehouseStaff = lockAdminRecipients
                ? userRepository.findActiveUsersWithRoleForUpdate(RoleName.WAREHOUSE)
                : userRepository.findActiveUsersWithRole(RoleName.WAREHOUSE);
        warehouseStaff.forEach(wh -> staffEmails.add(normalize(wh.getEmail())));
        return List.copyOf(staffEmails);
    }

    private Set<UUID> markIncomingMessagesRead(List<DistributorShipmentMessage> messages, String actor,
                                               Set<UUID> requestedIds) {
        List<UUID> incomingMessageIds = messages.stream()
                .filter(message -> !actor.equalsIgnoreCase(message.getSenderEmail()))
                .map(DistributorShipmentMessage::getId)
                .filter(messageId -> requestedIds.isEmpty() || requestedIds.contains(messageId))
                .toList();
        if (incomingMessageIds.isEmpty()) return Set.of();
        Map<UUID, DistributorShipmentMessageRead> receipts = messageReadRepository
                .findForRecipientAndMessageIds(incomingMessageIds, actor).stream()
                .collect(Collectors.toMap(receipt -> receipt.getId().getMessageId(), Function.identity()));
        Instant readAt = Instant.now();
        receipts.values().stream()
                .filter(receipt -> receipt.getReadAt() == null)
                .forEach(receipt -> receipt.setReadAt(readAt));
        return receipts.values().stream()
                .filter(receipt -> receipt.getReadAt() != null)
                .map(receipt -> receipt.getId().getMessageId())
                .collect(Collectors.toSet());
    }

    private boolean matchesSearch(Shipment shipment, String query) {
        return normalize(shipment.getShipmentCode()).contains(query)
                || normalize(shipment.getOrderCodes()).contains(query)
                || normalize(shipment.getLotCode()).contains(query)
                || normalize(shipment.getOrigin()).contains(query)
                || normalize(shipment.getDestination()).contains(query)
                || normalize(shipment.getDriverName()).contains(query);
    }

    private String counterpartName(Shipment shipment, boolean isAdmin) {
        if (!isAdmin) return "Admin điều phối";
        String email = shipment.getDistributorEmail();
        String driver = shipment.getDriverName();
        return driver == null || driver.isBlank() ? email : driver + " · " + email;
    }

    private String route(Shipment shipment) {
        return shipment.getOrigin() + " → " + shipment.getDestination();
    }

    private DistributorChatMessageResponse toResponse(DistributorShipmentMessage message, String actorEmail,
                                                      Set<UUID> readMessageIds) {
        boolean readByActor = normalize(message.getSenderEmail()).equals(actorEmail)
                || readMessageIds.contains(message.getId());
        return new DistributorChatMessageResponse(message.getId(), message.getShipmentCode(), message.getSenderEmail(),
                message.getSenderName(), message.getSenderRole().name(), message.getContent(), readByActor, message.getSentAt(),
                message.getClientMessageId());
    }

    private String preview(String value) {
        return value.length() <= 160 ? value : value.substring(0, 157) + "...";
    }

    private String normalize(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }
}
