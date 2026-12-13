package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.CodReconciliation;
import com.example.myfullstackapp.service.CodReconciliationService;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/distributor/cod-reconciliations")
@PreAuthorize("hasAnyRole('DISTRIBUTOR', 'ADMIN')")
@RequiredArgsConstructor
public class CodReconciliationController {
    private final CodReconciliationService codReconciliationService;

    public record AmountActionRequest(@Min(0) long amount, String evidence, String note) {}
    public record VerifyRequest(String note) {}

    @GetMapping
    public ApiResponse<List<CodReconciliation>> list(Authentication authentication) {
        return ApiResponse.ok("COD reconciliations retrieved",
                codReconciliationService.list(actor(authentication), isAdmin(authentication)));
    }

    @PostMapping("/{id}/collect")
    public ApiResponse<CodReconciliation> collect(@PathVariable Long id, @RequestBody AmountActionRequest req, Authentication authentication) {
        return ApiResponse.ok("COD collected",
                codReconciliationService.collect(id, req.amount(), req.evidence(), req.note(), actor(authentication), isAdmin(authentication)));
    }

    @PostMapping("/{id}/handover")
    public ApiResponse<CodReconciliation> handOver(@PathVariable Long id, @RequestBody AmountActionRequest req, Authentication authentication) {
        return ApiResponse.ok("COD handed over",
                codReconciliationService.handOver(id, req.amount(), req.evidence(), req.note(), actor(authentication), isAdmin(authentication)));
    }

    @PostMapping("/{id}/verify")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<CodReconciliation> verify(@PathVariable Long id, @RequestBody(required = false) VerifyRequest req, Authentication authentication) {
        return ApiResponse.ok("COD verified",
                codReconciliationService.verify(id, req == null ? null : req.note(), actor(authentication), isAdmin(authentication)));
    }

    private String actor(Authentication auth) {
        if (auth == null || !auth.isAuthenticated() || auth.getName() == null) throw new AccessDeniedException("Chưa đăng nhập");
        return auth.getName();
    }

    private boolean isAdmin(Authentication auth) {
        return auth != null && auth.getAuthorities().stream().anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
    }
}

