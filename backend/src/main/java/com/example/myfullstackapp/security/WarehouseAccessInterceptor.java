package com.example.myfullstackapp.security;

import com.example.myfullstackapp.entity.WarehouseUserAssignment.AccessRole;
import com.example.myfullstackapp.service.WarehouseAccessService;
import com.example.myfullstackapp.service.WarehouseSecurityAuditService;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;

import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Enforces warehouse-scoped RBAC across all /api/v1/warehouses/** endpoints without requiring
 * duplicated security annotations across individual warehouse controllers.
 */
public class WarehouseAccessInterceptor implements HandlerInterceptor {
    private final WarehouseAccessService accessService;
    private final WarehouseSecurityAuditService securityAuditService;

    public WarehouseAccessInterceptor(WarehouseAccessService accessService) {
        this(accessService, null);
    }

    public WarehouseAccessInterceptor(
            WarehouseAccessService accessService,
            WarehouseSecurityAuditService securityAuditService) {
        this.accessService = accessService;
        this.securityAuditService = securityAuditService;
    }

    @Override
    public boolean preHandle(
            HttpServletRequest request, HttpServletResponse response, Object handler) {
        String method = request.getMethod();
        if ("OPTIONS".equalsIgnoreCase(method)) return true;

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) return true;
        if (accessService.isAdmin(auth)) return true;
        if (!accessService.isWarehouseStaff(auth)) return true;

        String uri = request.getRequestURI();
        if (uri == null || !uri.startsWith("/api/v1/warehouses")) return true;

        UUID warehouseId = extractWarehouseId(request, uri);
        if (warehouseId == null) {
            String normalized = uri.endsWith("/") ? uri.substring(0, uri.length() - 1) : uri;
            if ("POST".equalsIgnoreCase(method) && "/api/v1/warehouses".equals(normalized)) {
                try {
                    accessService.assertCanCreateWarehouse(auth);
                } catch (AccessDeniedException ex) {
                    recordAccessDenied(null, auth, request, ex.getMessage());
                    throw ex;
                }
            }
            return true;
        }

        AccessRole required = resolveRequiredRole(method, uri, warehouseId);
        try {
            accessService.assertWarehouseAccess(auth, warehouseId, required);
        } catch (AccessDeniedException ex) {
            recordAccessDenied(warehouseId, auth, request, ex.getMessage());
            throw ex;
        }
        return true;
    }

    private void recordAccessDenied(
            UUID warehouseId, Authentication auth, HttpServletRequest request, String reason) {
        if (securityAuditService == null) return;
        String actor = auth != null ? auth.getName() : "anonymous";
        securityAuditService.recordFromRequest(
                warehouseId, actor, "ACCESS_DENIED", "DENY", request, reason);
    }

    @SuppressWarnings("unchecked")
    private UUID extractWarehouseId(HttpServletRequest request, String uri) {
        Object attr = request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        if (attr instanceof Map<?, ?> map) {
            Object raw = map.get("warehouseId");
            if (raw == null && isRootWarehouseItemPath(uri)) {
                raw = map.get("id");
            }
            if (raw instanceof String s) {
                return parseUuidOrNull(s);
            }
        }
        return null;
    }

    private boolean isRootWarehouseItemPath(String uri) {
        String prefix = "/api/v1/warehouses/";
        if (!uri.startsWith(prefix)) return false;
        String rest = uri.substring(prefix.length());
        if (rest.startsWith("network")
                || rest.startsWith("destinations")
                || rest.startsWith("my-access")) {
            return false;
        }
        String firstSegment = rest.contains("/") ? rest.substring(0, rest.indexOf('/')) : rest;
        return parseUuidOrNull(firstSegment) != null;
    }

    private AccessRole resolveRequiredRole(String method, String uri, UUID warehouseId) {
        String m = method.toUpperCase(Locale.ROOT);
        String base = "/api/v1/warehouses/" + warehouseId;
        String suffix = uri.startsWith(base) ? uri.substring(base.length()) : "";
        if (suffix.endsWith("/") && suffix.length() > 1) {
            suffix = suffix.substring(0, suffix.length() - 1);
        }

        // Staff assignment management, security audit logs, and warehouse master mutations require MANAGER.
        if (suffix.startsWith("/assignments") || suffix.startsWith("/security-audit")) {
            return AccessRole.MANAGER;
        }
        if ((suffix.isEmpty() || "/status".equals(suffix))
                && ("PUT".equals(m) || "DELETE".equals(m) || "PATCH".equals(m))) {
            return AccessRole.MANAGER;
        }

        // Read-only endpoints require VIEWER.
        if ("GET".equals(m) || "HEAD".equals(m)) {
            return AccessRole.VIEWER;
        }
        if ("POST".equals(m)
                && ("/inventory/labels".equals(suffix) || "/fefo".equals(suffix))) {
            return AccessRole.VIEWER;
        }

        // All operational writes require OPERATOR+.
        return AccessRole.OPERATOR;
    }

    private UUID parseUuidOrNull(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return UUID.fromString(value.trim());
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }
}
