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

    @Test
    void resolveContextRejectsInvalidShipmentItemOrderItemOrLotCode() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        ShipmentItemRepository shipmentItems = mock(ShipmentItemRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, shipmentItems, messages, reads, users,
                mock(DistributorNotificationService.class), mock(ApplicationEventPublisher.class), mock(DistributorShipmentChatRateLimiter.class));

        Shipment shipment = Shipment.builder().id(10L).shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        User distributor = User.builder().id(UUID.randomUUID()).email("driver@example.com").fullName("Driver").build();
        com.example.myfullstackapp.entity.Order order = com.example.myfullstackapp.entity.Order.builder().id(1L).orderCode("ORD-1").build();
        com.example.myfullstackapp.entity.OrderItem oi = com.example.myfullstackapp.entity.OrderItem.builder().id(100L).order(order).name("Xà lách").build();
        com.example.myfullstackapp.entity.ShipmentItem item = com.example.myfullstackapp.entity.ShipmentItem.builder()
                .id(500L).shipment(shipment).orderItem(oi).lotCode("LOT-A").build();

        when(shipments.findByShipmentCodeIgnoreCase("SHIP-10")).thenReturn(Optional.of(shipment));
        when(users.findByEmailIgnoreCase("driver@example.com")).thenReturn(Optional.of(distributor));
        when(shipmentItems.findByIdAndShipmentId(999L, 10L)).thenReturn(Optional.empty());
        when(shipmentItems.findByIdAndShipmentId(500L, 10L)).thenReturn(Optional.of(item));

        assertThrows(AccessDeniedException.class, () -> service.send("SHIP-10",
                new CreateDistributorChatMessageRequest("Hỏi lô", UUID.randomUUID(), 100L, 999L, "LOT-A"),
                "driver@example.com", false));
        assertThrows(IllegalArgumentException.class, () -> service.send("SHIP-10",
                new CreateDistributorChatMessageRequest("Hỏi lô", UUID.randomUUID(), 101L, 500L, "LOT-A"),
                "driver@example.com", false));
        assertThrows(IllegalArgumentException.class, () -> service.send("SHIP-10",
                new CreateDistributorChatMessageRequest("Hỏi lô", UUID.randomUUID(), 100L, 500L, "LOT-OTHER"),
                "driver@example.com", false));
    }

    @Test
    void createReceiptIncidentSupportsPartialAndDamagedWithSystemRole() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorNotificationService notifications = mock(DistributorNotificationService.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads, users,
                notifications, events, mock(DistributorShipmentChatRateLimiter.class));

        Shipment shipment = Shipment.builder().id(10L).shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        com.example.myfullstackapp.entity.Order order = com.example.myfullstackapp.entity.Order.builder().id(1L).orderCode("ORD-1").build();
        com.example.myfullstackapp.entity.OrderItem oi = com.example.myfullstackapp.entity.OrderItem.builder().id(100L).order(order).name("Cà chua").build();
        when(users.findActiveUsersWithRole(com.example.myfullstackapp.entity.RoleName.ADMIN)).thenReturn(List.of(
                User.builder().email("admin@example.com").build()));
        when(messages.save(any())).thenAnswer(inv -> {
            DistributorShipmentMessage msg = inv.getArgument(0);
            msg.setId(UUID.randomUUID());
            return msg;
        });

        com.example.myfullstackapp.entity.ShipmentItem partialItem = com.example.myfullstackapp.entity.ShipmentItem.builder()
                .id(501L).shipment(shipment).orderItem(oi).lotCode("LOT-P")
                .plannedQuantity(new java.math.BigDecimal("10")).receivedQuantity(new java.math.BigDecimal("8"))
                .damagedQuantity(java.math.BigDecimal.ZERO).unit("kg")
                .itemStatus(com.example.myfullstackapp.entity.ShipmentItemStatus.PARTIAL).build();
        com.example.myfullstackapp.entity.ShipmentItem damagedItem = com.example.myfullstackapp.entity.ShipmentItem.builder()
                .id(502L).shipment(shipment).orderItem(oi).lotCode("LOT-D")
                .plannedQuantity(new java.math.BigDecimal("10")).receivedQuantity(new java.math.BigDecimal("7"))
                .damagedQuantity(new java.math.BigDecimal("3")).unit("kg")
                .itemStatus(com.example.myfullstackapp.entity.ShipmentItemStatus.DAMAGED).build();

        service.createReceiptIncident(shipment, partialItem);
        service.createReceiptIncident(shipment, damagedItem);

        ArgumentCaptor<DistributorShipmentMessage> captor = ArgumentCaptor.forClass(DistributorShipmentMessage.class);
        verify(messages, times(2)).save(captor.capture());
        List<DistributorShipmentMessage> saved = captor.getAllValues();
        assertEquals(com.example.myfullstackapp.entity.DistributorMessageSenderRole.SYSTEM, saved.get(0).getSenderRole());
        assertEquals(com.example.myfullstackapp.entity.DistributorShipmentMessageType.SHORTAGE, saved.get(0).getMessageType());
        assertEquals(com.example.myfullstackapp.entity.DistributorMessageSenderRole.SYSTEM, saved.get(1).getSenderRole());
        assertEquals(com.example.myfullstackapp.entity.DistributorShipmentMessageType.DAMAGE, saved.get(1).getMessageType());
        verifyNoInteractions(notifications);
    }

    @Test
    void createTemperatureAlertDeduplicatesWithinCooldownWindow() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        DistributorShipmentMessageRepository messages = mock(DistributorShipmentMessageRepository.class);
        DistributorShipmentMessageReadRepository reads = mock(DistributorShipmentMessageReadRepository.class);
        UserRepository users = mock(UserRepository.class);
        DistributorNotificationService notifications = mock(DistributorNotificationService.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        DistributorShipmentChatService service = new DistributorShipmentChatService(shipments, mock(ShipmentItemRepository.class), messages, reads, users,
                notifications, events, mock(DistributorShipmentChatRateLimiter.class));

        Shipment shipment = Shipment.builder().id(10L).shipmentCode("SHIP-10").distributorEmail("driver@example.com").build();
        com.example.myfullstackapp.entity.Order order = com.example.myfullstackapp.entity.Order.builder().id(1L).orderCode("ORD-1").build();
        com.example.myfullstackapp.entity.OrderItem oi = com.example.myfullstackapp.entity.OrderItem.builder().id(100L).order(order).name("Dâu tây").build();
        com.example.myfullstackapp.entity.ShipmentItem item = com.example.myfullstackapp.entity.ShipmentItem.builder()
                .id(503L).shipment(shipment).orderItem(oi).lotCode("LOT-T").build();

        when(users.findActiveUsersWithRole(com.example.myfullstackapp.entity.RoleName.ADMIN)).thenReturn(List.of(
                User.builder().email("admin@example.com").build()));
        when(messages.save(any())).thenAnswer(inv -> {
            DistributorShipmentMessage msg = inv.getArgument(0);
            msg.setId(UUID.randomUUID());
            return msg;
        });
        when(messages.existsByShipmentCodeIgnoreCaseAndShipmentItemIdAndMessageTypeAndSentAtAfter(
                eq("SHIP-10"), eq(503L), eq(com.example.myfullstackapp.entity.DistributorShipmentMessageType.TEMPERATURE_ALERT), any()))
                .thenReturn(false)
                .thenReturn(true);

        service.createTemperatureAlert(shipment, item, 9.5, "2-5°C", "Quá ngưỡng");
        service.createTemperatureAlert(shipment, item, 9.8, "2-5°C", "Quá ngưỡng lặp");

        verify(messages, times(1)).save(any());
        verify(notifications, times(1)).notifyAdmins(eq(DistributorNotificationType.INCIDENT_REPORTED), any(), any(), eq("SHIP-10"));
    }

    @Test
    void recordTrackingHandlesNullTemperatureRequirementAndParsesHyphenRangeCorrectly() {
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        com.example.myfullstackapp.repository.ShipmentTrackingEventRepository trackingEvents = mock(com.example.myfullstackapp.repository.ShipmentTrackingEventRepository.class);
        com.example.myfullstackapp.repository.ShipmentReceiptRepository receipts = mock(com.example.myfullstackapp.repository.ShipmentReceiptRepository.class);
        com.example.myfullstackapp.repository.OrderRepository orders = mock(com.example.myfullstackapp.repository.OrderRepository.class);
        ShipmentItemRepository shipmentItems = mock(ShipmentItemRepository.class);
        com.example.myfullstackapp.repository.ProductRepository products = mock(com.example.myfullstackapp.repository.ProductRepository.class);
        DistributorShipmentChatService chatService = mock(DistributorShipmentChatService.class);

        DistributorShipmentService shipmentService = new DistributorShipmentService(
                shipments, trackingEvents, chatService, receipts, orders, mock(com.example.myfullstackapp.repository.HarvestLotRepository.class),
                mock(ApplicationEventPublisher.class), mock(DistributorNotificationService.class),
                mock(com.example.myfullstackapp.repository.WarehouseOrderQuery.class), mock(com.example.myfullstackapp.repository.WarehouseDocumentRepository.class),
                mock(com.example.myfullstackapp.repository.WarehouseRepository.class), mock(com.example.myfullstackapp.repository.WarehouseLotQuery.class),
                mock(com.example.myfullstackapp.repository.StockMovementRepository.class));
        org.springframework.test.util.ReflectionTestUtils.setField(shipmentService, "shipmentItemRepository", shipmentItems);
        org.springframework.test.util.ReflectionTestUtils.setField(shipmentService, "productRepository", products);
        org.springframework.test.util.ReflectionTestUtils.setField(shipmentService, "shipmentChatService", chatService);

        Shipment shipment = Shipment.builder().id(10L).shipmentCode("SHIP-10").distributorEmail("driver@example.com").status("IN_TRANSIT").build();
        com.example.myfullstackapp.entity.ShipmentItem noTempItem = com.example.myfullstackapp.entity.ShipmentItem.builder()
                .id(601L).shipment(shipment).productId("PROD-NONE").lotCode("LOT-NONE").build();
        com.example.myfullstackapp.entity.ShipmentItem rangeItem = com.example.myfullstackapp.entity.ShipmentItem.builder()
                .id(602L).shipment(shipment).productId("PROD-COLD").lotCode("LOT-COLD").build();

        com.example.myfullstackapp.entity.Product pNone = com.example.myfullstackapp.entity.Product.builder().id("PROD-NONE").temperature(null).build();
        com.example.myfullstackapp.entity.Product pCold = com.example.myfullstackapp.entity.Product.builder().id("PROD-COLD").temperature("2-5°C").build();

        when(shipments.findByCodeForUpdate("SHIP-10")).thenReturn(Optional.of(shipment));
        when(shipmentItems.findByShipmentIdOrderByIdAsc(10L)).thenReturn(List.of(noTempItem, rangeItem));
        when(products.findAllById(any())).thenReturn(List.of(pNone, pCold));
        when(products.findById("PROD-NONE")).thenReturn(Optional.of(pNone));
        when(products.findById("PROD-COLD")).thenReturn(Optional.of(pCold));
        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(10L)).thenReturn(List.of());
        when(receipts.findByShipmentId(10L)).thenReturn(Optional.empty());

        // 3.5°C is inside 2-5°C, and PROD-NONE has null requirement -> no NPE, no alert
        shipmentService.addTrackingEvent("SHIP-10",
                new com.example.myfullstackapp.dto.distributor.CreateTrackingEventRequest("Đà Lạt", 3.5, 80.0, null, "Đang chạy", null, null, null),
                "driver@example.com", false);
        verifyNoInteractions(chatService);

        // 7.0°C is outside 2-5°C -> alert created for rangeItem only
        shipmentService.addTrackingEvent("SHIP-10",
                new com.example.myfullstackapp.dto.distributor.CreateTrackingEventRequest("Đà Lạt", 7.0, 80.0, null, "Nhiệt độ tăng", null, null, null),
                "driver@example.com", false);
        verify(chatService, times(1)).createTemperatureAlert(eq(shipment), eq(rangeItem), eq(7.0), eq("2-5°C"), eq("Nhiệt độ tăng"));
    }

    private DistributorShipmentMessage incomingMessage(String shipmentCode, String senderEmail) {
        return DistributorShipmentMessage.builder().id(UUID.randomUUID()).shipmentCode(shipmentCode)
                .senderId(UUID.randomUUID()).senderEmail(senderEmail).senderName("Admin")
                .senderRole(com.example.myfullstackapp.entity.DistributorMessageSenderRole.ADMIN)
                .content("Tin nhắn").build();
    }
}
