package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.distributor.CreateDistributorChatMessageRequest;
import com.example.myfullstackapp.dto.distributor.DistributorChatMessageResponse;
import com.example.myfullstackapp.dto.distributor.DistributorChatErrorResponse;
import com.example.myfullstackapp.dto.distributor.DistributorChatTypingRequest;
import com.example.myfullstackapp.dto.distributor.MarkDistributorChatMessagesReadRequest;
import com.example.myfullstackapp.exception.DistributorChatRateLimitException;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.service.DistributorShipmentChatService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

/** REST history/fallback plus the STOMP send endpoint for shipment chat. */
@RestController
@RequestMapping("/api/v1/distributor/shipments/{shipmentCode}/messages")
@PreAuthorize("hasAnyRole('DISTRIBUTOR', 'ADMIN', 'WAREHOUSE')")
@RequiredArgsConstructor
@Slf4j
public class DistributorShipmentChatController {
    private final DistributorShipmentChatService chatService;
    private final SimpMessagingTemplate messagingTemplate;

    @GetMapping
    public ApiResponse<List<DistributorChatMessageResponse>> history(@PathVariable String shipmentCode, Authentication authentication) {
        return ApiResponse.ok("Shipment messages retrieved", chatService.history(shipmentCode, actor(authentication), isStaffAllAccess(authentication)));
    }

    @PostMapping
    public ApiResponse<DistributorChatMessageResponse> sendRest(@PathVariable String shipmentCode,
                                                                 @Valid @RequestBody CreateDistributorChatMessageRequest request,
                                                                 Authentication authentication) {
        return ApiResponse.ok("Shipment message sent", send(shipmentCode, request, authentication, "rest"));
    }

    @PatchMapping("/read")
    public ApiResponse<Long> markRead(@PathVariable String shipmentCode,
                                      @RequestBody(required = false) MarkDistributorChatMessagesReadRequest request,
                                      Authentication authentication) {
        return ApiResponse.ok("Shipment messages marked as read",
                chatService.markRead(shipmentCode, request, actor(authentication), isStaffAllAccess(authentication)));
    }

    @MessageMapping("/distributor/shipments/{shipmentCode}/chat")
    public void sendWebSocket(@DestinationVariable String shipmentCode, @Valid @Payload CreateDistributorChatMessageRequest request,
                              Principal principal) {
        if (!(principal instanceof Authentication authentication)) {
            log.warn("distributor_chat_send_rejected transport=stomp reason=unauthenticated");
            throw new AccessDeniedException("WebSocket chưa được xác thực");
        }
        if (!isStaffAllAccess(authentication) && !isDistributor(authentication)) {
            log.warn("distributor_chat_send_rejected transport=stomp actor={} reason=invalid_role", authentication.getName());
            throw new AccessDeniedException("Chỉ Admin, Thủ kho hoặc Distributor có thể trao đổi chuyến hàng");
        }
        send(shipmentCode, request, authentication, "stomp");
    }

    @MessageMapping("/distributor/shipments/{shipmentCode}/typing")
    public void typingWebSocket(@DestinationVariable String shipmentCode,
                                @Payload DistributorChatTypingRequest request,
                                Principal principal) {
        if (!(principal instanceof Authentication authentication)) {
            log.warn("distributor_chat_typing_rejected reason=unauthenticated");
            throw new AccessDeniedException("WebSocket chưa được xác thực");
        }
        if (!isStaffAllAccess(authentication) && !isDistributor(authentication)) {
            log.warn("distributor_chat_typing_rejected actor={} reason=invalid_role", authentication.getName());
            throw new AccessDeniedException("Chỉ Admin, Thủ kho hoặc Distributor có thể trao đổi chuyến hàng");
        }
        // Typing is deliberately best-effort. It must never reach the shared
        // chat error queue and falsely mark a pending message as failed.
        try {
            var dispatch = chatService.typingDispatch(shipmentCode, actor(authentication), isStaffAllAccess(authentication), request.isTyping());
            String destination = "/queue/distributor/chat/" + dispatch.signal().shipmentCode() + "/typing";
            dispatch.recipientEmails().stream().distinct().forEach(recipient ->
                    messagingTemplate.convertAndSendToUser(recipient, destination, dispatch.signal()));
        } catch (RuntimeException exception) {
            log.debug("distributor_chat_typing_dropped actor={} shipment={} failure={}", authentication.getName(),
                    shipmentCode == null ? "" : shipmentCode.trim(), exception.getClass().getSimpleName());
        }
    }

    private DistributorChatMessageResponse send(String shipmentCode, CreateDistributorChatMessageRequest request,
                                                Authentication authentication, String transport) {
        String actor = actor(authentication);
        boolean allAccess = isStaffAllAccess(authentication);
        try {
            return chatService.send(shipmentCode, request, actor, allAccess);
        } catch (DataIntegrityViolationException exception) {
            if (request.clientMessageId() == null) throw exception;
            DistributorChatMessageResponse existing = chatService.findExistingByClientMessageId(
                    shipmentCode, request.clientMessageId(), actor, allAccess);
            if (existing != null) return existing;
            throw exception;
        } catch (RuntimeException exception) {
            log.warn("distributor_chat_send_failed transport={} actor={} shipment={} failure={}", transport, actor,
                    shipmentCode == null ? "" : shipmentCode.trim(), exception.getClass().getSimpleName());
            throw exception;
        }
    }

    @MessageExceptionHandler(DistributorChatRateLimitException.class)
    @SendToUser(value = "/queue/distributor/chat/errors", broadcast = false)
    public DistributorChatErrorResponse rateLimit(DistributorChatRateLimitException exception) {
        return new DistributorChatErrorResponse("CHAT_RATE_LIMITED", exception.getMessage(), exception.getRetryAfterSeconds());
    }

    @MessageExceptionHandler({AccessDeniedException.class, IllegalArgumentException.class, ConflictException.class})
    @SendToUser(value = "/queue/distributor/chat/errors", broadcast = false)
    public DistributorChatErrorResponse rejected(RuntimeException exception) {
        return new DistributorChatErrorResponse("CHAT_SEND_REJECTED", "Không thể gửi tin nhắn này.", null);
    }

    private String actor(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication.getName() == null) {
            throw new AccessDeniedException("Vui lòng đăng nhập để trao đổi chuyến hàng");
        }
        return authentication.getName();
    }

    private boolean isStaffAllAccess(Authentication authentication) {
        return authentication != null && authentication.getAuthorities().stream()
                .anyMatch(authority -> "ROLE_ADMIN".equals(authority.getAuthority())
                        || "ROLE_WAREHOUSE".equals(authority.getAuthority()));
    }

    private boolean isDistributor(Authentication authentication) {
        return authentication != null && authentication.getAuthorities().stream()
                .anyMatch(authority -> "ROLE_DISTRIBUTOR".equals(authority.getAuthority()));
    }
}
