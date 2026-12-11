package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.distributor.DistributorChatInboxResponse;
import com.example.myfullstackapp.service.DistributorShipmentChatService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Inbox summaries for the Admin ↔ Distributor shipment-chat threads. */
@RestController
@RequestMapping("/api/v1/distributor/chat")
@PreAuthorize("hasAnyRole('DISTRIBUTOR', 'ADMIN', 'WAREHOUSE')")
@RequiredArgsConstructor
public class DistributorShipmentChatInboxController {
    private final DistributorShipmentChatService chatService;

    @GetMapping("/inbox")
    public ApiResponse<List<DistributorChatInboxResponse>> inbox(
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            Authentication authentication
    ) {
        return ApiResponse.ok("Shipment chat inbox retrieved",
                chatService.inbox(actor(authentication), isStaffAllAccess(authentication), q, unreadOnly));
    }

    private String actor(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication.getName() == null) {
            throw new AccessDeniedException("Vui lòng đăng nhập để xem hộp thư vận chuyển");
        }
        return authentication.getName();
    }

    private boolean isStaffAllAccess(Authentication authentication) {
        return authentication.getAuthorities().stream()
                .anyMatch(authority -> "ROLE_ADMIN".equals(authority.getAuthority())
                        || "ROLE_WAREHOUSE".equals(authority.getAuthority()));
    }
}
