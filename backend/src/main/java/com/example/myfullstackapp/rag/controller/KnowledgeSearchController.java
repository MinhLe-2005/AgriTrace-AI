package com.example.myfullstackapp.rag.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.dto.KnowledgeDebugSearchRequest;
import com.example.myfullstackapp.rag.dto.KnowledgeSearchRequest;
import com.example.myfullstackapp.rag.dto.KnowledgeSearchResponse;
import com.example.myfullstackapp.rag.service.KnowledgeRetrievalService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashSet;
import java.util.Set;

@RestController
@RequiredArgsConstructor
public class KnowledgeSearchController {
    private final KnowledgeRetrievalService retrievalService;

    @PostMapping("/api/v1/knowledge/search")
    public ApiResponse<KnowledgeSearchResponse> search(
            @Valid @RequestBody KnowledgeSearchRequest request,
            Authentication authentication) {
        Set<RoleName> effectiveRoles = resolveRoles(authentication);
        String actorEmail = resolveActorEmail(authentication);
        boolean isAdmin = effectiveRoles.contains(RoleName.ADMIN);
        KnowledgeSearchResponse response = retrievalService.search(
                request.query(), request.topK(), actorEmail, effectiveRoles, isAdmin);
        return ApiResponse.ok("Knowledge retrieval completed", response);
    }

    @PostMapping("/api/v1/admin/knowledge/retrieval-debug")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<KnowledgeSearchResponse> debugSearch(
            @Valid @RequestBody KnowledgeDebugSearchRequest request,
            Authentication authentication) {
        Set<RoleName> roles = request.simulateRoles() != null
                ? new LinkedHashSet<>(request.simulateRoles())
                : resolveRoles(authentication);
        String actorEmail = resolveActorEmail(authentication);
        KnowledgeSearchResponse response = retrievalService.search(
                request.query(), request.topK(), actorEmail, roles, true);
        return ApiResponse.ok("Admin retrieval debug completed", response);
    }

    private static String resolveActorEmail(Authentication authentication) {
        if (authentication == null
                || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            return null;
        }
        return authentication.getName();
    }

    private static Set<RoleName> resolveRoles(Authentication authentication) {
        if (authentication == null
                || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            return Set.of();
        }
        Set<RoleName> roles = new LinkedHashSet<>();
        for (GrantedAuthority authority : authentication.getAuthorities()) {
            String raw = authority.getAuthority();
            if (raw == null) continue;
            String normalized = raw.startsWith("ROLE_") ? raw.substring(5) : raw;
            try {
                roles.add(RoleName.valueOf(normalized));
            } catch (IllegalArgumentException ignored) {
                // Ignore non-domain authorities
            }
        }
        return roles;
    }
}
