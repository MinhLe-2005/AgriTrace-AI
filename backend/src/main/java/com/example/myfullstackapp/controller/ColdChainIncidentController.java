package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.ColdChainIncident;
import com.example.myfullstackapp.entity.ColdChainIncidentDecision;
import com.example.myfullstackapp.service.ColdChainIncidentService;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;

@RestController
@RequestMapping("/api/v1/distributor/incidents")
@PreAuthorize("hasAnyRole('DISTRIBUTOR', 'ADMIN')")
@RequiredArgsConstructor
public class ColdChainIncidentController {
    private final ColdChainIncidentService incidentService;

    public record ReviewRequest(@NotNull ColdChainIncidentDecision decision, String note) {}
    public record ReturnShipmentRequest(String driverName, String vehicleNumber) {}
    public record AdjustInventoryRequest(BigDecimal returnedQuantity, String note) {}
    public record AdjustCodRefundRequest(long refundAmount) {}

    @GetMapping
    public ApiResponse<List<ColdChainIncident>> list(Authentication authentication) {
        return ApiResponse.ok("Cold-chain incidents retrieved",
                incidentService.list(actor(authentication), isAdmin(authentication)));
    }

    @PostMapping("/{id}/review")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<ColdChainIncident> review(@PathVariable Long id, @RequestBody ReviewRequest req, Authentication authentication) {
        return ApiResponse.ok("Incident reviewed",
                incidentService.review(id, req.decision(), req.note(), actor(authentication), isAdmin(authentication)));
    }

    @PostMapping("/{id}/return-shipment")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<ColdChainIncident> createReturnShipment(@PathVariable Long id, @RequestBody(required = false) ReturnShipmentRequest req, Authentication authentication) {
        return ApiResponse.ok("Return shipment created",
                incidentService.createReturnShipment(id, req == null ? null : req.driverName(), req == null ? null : req.vehicleNumber(), actor(authentication), isAdmin(authentication)));
    }

    @PostMapping("/{id}/adjust-inventory")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<ColdChainIncident> adjustInventory(@PathVariable Long id, @RequestBody AdjustInventoryRequest req, Authentication authentication) {
        return ApiResponse.ok("Inventory adjusted",
                incidentService.adjustInventory(id, req.returnedQuantity(), req.note(), isAdmin(authentication)));
    }

    @PostMapping("/{id}/adjust-cod-refund")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<ColdChainIncident> adjustCodAndRefund(@PathVariable Long id, @RequestBody AdjustCodRefundRequest req, Authentication authentication) {
        return ApiResponse.ok("COD and refund adjusted",
                incidentService.adjustCodAndRefund(id, req.refundAmount(), isAdmin(authentication)));
    }

    @PostMapping("/{id}/close")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<ColdChainIncident> close(@PathVariable Long id, Authentication authentication) {
        return ApiResponse.ok("Incident closed",
                incidentService.close(id, isAdmin(authentication)));
    }

    private String actor(Authentication auth) {
        if (auth == null || !auth.isAuthenticated() || auth.getName() == null) throw new AccessDeniedException("Chưa đăng nhập");
        return auth.getName();
    }

    private boolean isAdmin(Authentication auth) {
        return auth != null && auth.getAuthorities().stream().anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
    }
}

