package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.CreateDistributorChatMessageRequest;
import com.example.myfullstackapp.dto.distributor.DistributorChatInboxResponse;
import com.example.myfullstackapp.dto.distributor.MarkDistributorChatMessagesReadRequest;
import com.example.myfullstackapp.entity.DistributorNotificationType;
import com.example.myfullstackapp.entity.DistributorShipmentMessage;
import com.example.myfullstackapp.entity.DistributorShipmentMessageRead;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.event.DistributorShipmentMessageCreated;
import com.example.myfullstackapp.repository.DistributorShipmentMessageRepository;
import com.example.myfullstackapp.repository.DistributorShipmentMessageReadRepository;
import com.example.myfullstackapp.repository.ShipmentItemRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;

import java.util.Optional;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import org.mockito.ArgumentCaptor;
import static org.mockito.Mockito.*;

class DistributorShipmentChatServiceTest {
    @Test
    void adminMessageIsPersistedAndNotifiesAssignedDistributor() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorNotificationService notifications = mock(DistributorNotificationService.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        DistributorShipmentChatRateLimiter limiter = mock(DistributorShipmentChatRateLimiter.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads, users, notifications, events, limiter);
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        User admin = User.builder().email("admin@example.com").fullName("Admin").build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(users.findByEmailIgnoreCase("admin@example.com")).thenReturn(Optional.of(admin));
        when(messages.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        var response = service.send("SHIP-10", new CreateDistributorChatMessageRequest("Giao gấp trước 5h", UUID.randomUUID()), "admin@example.com", true);

        assertEquals("ADMIN", response.senderRole());
        assertEquals("Điều phối viên AgriTrace", response.senderName());
        verify(notifications).notifyDistributor("driver@example.com", DistributorNotificationType.NEW_MESSAGE,
                "Admin vừa nhắn tin", "Chuyến SHIP-10: Giao gấp trước 5h", "SHIP-10");
        verify(reads).saveAll(anyList());
        verify(events).publishEvent(any(DistributorShipmentMessageCreated.class));
        verify(limiter).check("admin@example.com");
    }

    @Test
    void rejectsChatAccessForDifferentDistributor() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class),
                mock(DistributorShipmentMessageRepository.class), mock(DistributorShipmentMessageReadRepository.class), mock(UserRepository.class),
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10"))
                .thenReturn(Optional.of(Shipment.builder().shipmentCode("SHIP-10").distributorEmail("owner@example.com").build()));

        assertThrows(AccessDeniedException.class, () -> service.history("SHIP-10", "other@example.com", false));
    }

    @Test
    void hidesUnassignedShipmentFromUnrelatedDistributor() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class),
                mock(DistributorShipmentMessageRepository.class), mock(DistributorShipmentMessageReadRepository.class), mock(UserRepository.class),
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10"))
                .thenReturn(Optional.of(Shipment.builder().shipmentCode("SHIP-10").build()));

        assertThrows(AccessDeniedException.class, () -> service.history("SHIP-10", "other@example.com", false));
    }

    @Test
    void distributorMessageCreatesOneUnreadReceiptPerAdminRecipient() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads, users,
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        User distributor = User.builder().email("driver@example.com").fullName("Driver").build();
        User firstAdmin = User.builder().email("admin.one@example.com").fullName("Admin One").build();
        User secondAdmin = User.builder().email("admin.two@example.com").fullName("Admin Two").build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(users.findByEmailIgnoreCase("driver@example.com")).thenReturn(Optional.of(distributor));
        when(users.findActiveUsersWithRoleForUpdate(any())).thenReturn(List.of(firstAdmin, secondAdmin));
        when(messages.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        service.send("SHIP-10", new CreateDistributorChatMessageRequest("Xe đã xuất phát", UUID.randomUUID()), "driver@example.com", false);

        ArgumentCaptor<List<DistributorShipmentMessageRead>> receipts = ArgumentCaptor.forClass(List.class);
        verify(reads).saveAll(receipts.capture());
        assertEquals(2, receipts.getValue().size());
        assertEquals(Set.of("admin.one@example.com", "admin.two@example.com"), receipts.getValue().stream()
                .map(receipt -> receipt.getId().getRecipientEmail()).collect(java.util.stream.Collectors.toSet()));
        assertTrue(receipts.getValue().stream().allMatch(receipt -> receipt.getReadAt() == null));
    }

    @Test
    void openingHistoryMarksOnlyTheCurrentRecipientsReceiptAsRead() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads,
                mock(UserRepository.class), mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        DistributorShipmentMessage message = DistributorShipmentMessage.builder()
                .id(UUID.randomUUID()).shipmentCode("SHIP-10").senderEmail("driver@example.com")
                .senderName("Driver").senderRole(com.example.myfullstackapp.entity.DistributorMessageSenderRole.DISTRIBUTOR)
                .senderId(UUID.randomUUID()).content("Đã đến kho").build();
        DistributorShipmentMessageRead receipt = DistributorShipmentMessageRead.unread(message, "admin@example.com");
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(messages.findByShipmentCodeIgnoreCaseOrderBySentAtAsc("SHIP-10")).thenReturn(List.of(message));
        when(reads.findForRecipientAndMessageIds(eq(List.of(message.getId())), eq("admin@example.com")))
                .thenReturn(List.of(receipt));

        var history = service.history("SHIP-10", "admin@example.com", true);

        assertNotNull(receipt.getReadAt());
        assertFalse(message.isRead());
        assertTrue(history.getFirst().readByMe());
    }

    @Test
    void inboxSearchAndUnreadFilterUseOnlyTheActorsShipmentConversations() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads,
                mock(UserRepository.class), mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        Shipment first = Shipment.builder().shipmentCode("SHIP-1").orderCodes("ORD-1").status("ASSIGNED")
                .distributorEmail("driver@example.com").driverName("Driver").origin("Kho A").destination("Điểm A").build();
        Shipment second = Shipment.builder().shipmentCode("SHIP-2").orderCodes("ORD-2,ORD-3").status("IN_TRANSIT")
                .distributorEmail("driver@example.com").driverName("Driver").origin("Kho B").destination("Điểm B").build();
        DistributorShipmentMessage latest = DistributorShipmentMessage.builder().id(UUID.randomUUID())
                .shipmentCode("SHIP-2").senderId(UUID.randomUUID()).senderEmail("admin@example.com")
                .senderName("Admin").senderRole(com.example.myfullstackapp.entity.DistributorMessageSenderRole.ADMIN)
                .content("Cập nhật lộ trình").sentAt(Instant.now()).build();
        when(shipments.findByDistributorEmailIgnoreCaseOrderByCreatedAtDesc("driver@example.com"))
                .thenReturn(List.of(first, second));
        when(messages.findNewestFirstByShipmentCodes(any())).thenReturn(List.of(latest));
        when(reads.countUnreadByShipmentCodes(eq("driver@example.com"), any())).thenReturn(List.of(
                new DistributorShipmentMessageReadRepository.ShipmentUnreadCount() {
                    @Override public String getShipmentCode() { return "SHIP-2"; }
                    @Override public long getUnreadCount() { return 2L; }
                }
        ));

        List<DistributorChatInboxResponse> inbox = service.inbox("driver@example.com", false, "ord-2", true);

        assertEquals(1, inbox.size());
        assertEquals("SHIP-2", inbox.getFirst().shipmentCode());
        assertEquals(2L, inbox.getFirst().unreadCount());
        assertEquals("Cập nhật lộ trình", inbox.getFirst().lastMessage());
    }

    @Test
    void explicitReadEndpointOnlyMarksTheRequestedIncomingMessage() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads,
                mock(UserRepository.class), mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        DistributorShipmentMessage first = incomingMessage("SHIP-10", "admin@example.com");
        DistributorShipmentMessage second = incomingMessage("SHIP-10", "admin@example.com");
        DistributorShipmentMessageRead receipt = DistributorShipmentMessageRead.unread(second, "driver@example.com");
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(messages.findByShipmentCodeIgnoreCaseOrderBySentAtAsc("SHIP-10")).thenReturn(List.of(first, second));
        when(reads.findForRecipientAndMessageIds(eq(List.of(second.getId())), eq("driver@example.com")))
                .thenReturn(List.of(receipt));

        long marked = service.markRead("SHIP-10", new MarkDistributorChatMessagesReadRequest(List.of(second.getId())),
                "driver@example.com", false);

        assertEquals(1L, marked);
        assertNotNull(receipt.getReadAt());
        assertFalse(first.isRead());
        assertFalse(second.isRead());
    }

    @Test
    void sameClientMessageIdReturnsPersistedMessageWithoutSendingAnotherEvent() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorNotificationService notifications = mock(DistributorNotificationService.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        DistributorShipmentChatRateLimiter limiter = mock(DistributorShipmentChatRateLimiter.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads, users,
                notifications, events, limiter);
        UUID clientMessageId = UUID.randomUUID();
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        User sender = User.builder().email("admin@example.com").fullName("Admin").build();
        DistributorShipmentMessage existing = DistributorShipmentMessage.builder().id(UUID.randomUUID())
                .shipmentCode("SHIP-10").senderId(UUID.randomUUID()).senderEmail("admin@example.com")
                .senderName("Admin").senderRole(com.example.myfullstackapp.entity.DistributorMessageSenderRole.ADMIN)
                .content("Tin đã lưu").clientMessageId(clientMessageId).build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(users.findByEmailIgnoreCase("admin@example.com")).thenReturn(Optional.of(sender));
        when(messages.findBySenderEmailAndClientMessageId("admin@example.com", clientMessageId))
                .thenReturn(Optional.of(existing));

        var response = service.send(" SHIP-10 ", new CreateDistributorChatMessageRequest("Tin fallback", clientMessageId),
                "Admin@Example.com ", true);

        assertEquals(existing.getId(), response.id());
        verify(messages, never()).save(any());
        verifyNoInteractions(reads, notifications, events, limiter);
    }

    @Test
    void resolvesExistingIdempotentMessageInFreshReadTransaction() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages,
                mock(DistributorShipmentMessageReadRepository.class), mock(UserRepository.class),
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        UUID clientMessageId = UUID.randomUUID();
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        DistributorShipmentMessage existing = DistributorShipmentMessage.builder().id(UUID.randomUUID())
                .shipmentCode("SHIP-10").senderId(UUID.randomUUID()).senderEmail("admin@example.com")
                .senderName("Admin").senderRole(com.example.myfullstackapp.entity.DistributorMessageSenderRole.ADMIN)
                .content("Tin đã lưu").clientMessageId(clientMessageId).build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(messages.findBySenderEmailAndClientMessageId("admin@example.com", clientMessageId))
                .thenReturn(Optional.of(existing));

        var response = service.findExistingByClientMessageId(" SHIP-10 ", clientMessageId, "Admin@Example.com ", true);

        assertEquals(existing.getId(), response.id());
        assertEquals(clientMessageId, response.clientMessageId());
    }

    @Test
    void typingDispatchUsesAuthorizedRecipientsWithoutPersistingAnything() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads, users,
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        User admin = User.builder().email("admin@example.com").fullName("Admin").build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(users.findByEmailIgnoreCase("admin@example.com")).thenReturn(Optional.of(admin));

        var dispatch = service.typingDispatch("SHIP-10", "admin@example.com", true, true);

        assertEquals("ADMIN", dispatch.signal().senderRole());
        assertEquals(List.of("driver@example.com"), dispatch.recipientEmails());
        verifyNoInteractions(messages, reads);
    }

    @Test
    void distributorTypingUsesNonLockingAdminLookupInReadOnlyTransaction() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class),
                mock(DistributorShipmentMessageRepository.class), mock(DistributorShipmentMessageReadRepository.class), users,
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));
        Shipment shipment = Shipment.builder().shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        User distributor = User.builder().email("driver@example.com").fullName("Driver").build();
        User admin = User.builder().email("admin@example.com").fullName("Admin").build();
        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(users.findByEmailIgnoreCase("driver@example.com")).thenReturn(Optional.of(distributor));
        when(users.findActiveUsersWithRole(com.example.myfullstackapp.entity.RoleName.ADMIN)).thenReturn(List.of(admin));

        var dispatch = service.typingDispatch("SHIP-10", "driver@example.com", false, true);

        assertEquals(List.of("admin@example.com"), dispatch.recipientEmails());
        verify(users).findActiveUsersWithRole(com.example.myfullstackapp.entity.RoleName.ADMIN);
        verify(users, never()).findActiveUsersWithRoleForUpdate(any());
    }

    private DistributorShipmentMessage incomingMessage(String shipmentCode, String senderEmail) {
        return DistributorShipmentMessage.builder().id(UUID.randomUUID()).shipmentCode(shipmentCode)
                .senderId(UUID.randomUUID()).senderEmail(senderEmail).senderName("Admin")
                .senderRole(com.example.myfullstackapp.entity.DistributorMessageSenderRole.ADMIN)
                .content("Tin nhắn").build();
    }
}
