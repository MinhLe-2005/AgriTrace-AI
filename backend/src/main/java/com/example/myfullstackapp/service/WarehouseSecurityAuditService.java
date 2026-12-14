package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseAccessDto.SecurityAuditLogView;
import com.example.myfullstackapp.entity.WarehouseSecurityAuditLog;
import com.example.myfullstackapp.repository.WarehouseSecurityAuditLogRepository;

import jakarta.servlet.http.HttpServletRequest;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class WarehouseSecurityAuditService {
    private final WarehouseSecurityAuditLogRepository repository;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(
            UUID warehouseId,
            String actor,
            String action,
            String outcome,
            String httpMethod,
            String requestUri,
            String clientIp,
            String userAgent,
            String detail) {
        saveEntry(
                warehouseId,
                actor,
                action,
                outcome,
                httpMethod,
                requestUri,
                clientIp,
                userAgent,
                detail);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordFromRequest(
            UUID warehouseId,
            String actor,
            String action,
            String outcome,
            HttpServletRequest request,
            String detail) {
        String method = request != null ? request.getMethod() : null;
        String uri = request != null ? request.getRequestURI() : null;
        String clientIp = extractClientIp(request);
        String userAgent = request != null ? request.getHeader("User-Agent") : null;
        saveEntry(warehouseId, actor, action, outcome, method, uri, clientIp, userAgent, detail);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordCurrentRequest(
            UUID warehouseId, String actor, String action, String outcome, String detail) {
        HttpServletRequest request = currentRequest();
        String method = request != null ? request.getMethod() : null;
        String uri = request != null ? request.getRequestURI() : null;
        String clientIp = extractClientIp(request);
        String userAgent = request != null ? request.getHeader("User-Agent") : null;
        saveEntry(warehouseId, actor, action, outcome, method, uri, clientIp, userAgent, detail);
    }

    @Transactional(readOnly = true)
    public List<SecurityAuditLogView> recentByWarehouse(UUID warehouseId) {
        return repository.findTop100ByWarehouseIdOrderByCreatedAtDesc(warehouseId).stream()
                .map(
                        entry ->
                                new SecurityAuditLogView(
                                        entry.getId(),
                                        entry.getWarehouseId(),
                                        entry.getActor(),
                                        entry.getAction(),
                                        entry.getOutcome(),
                                        entry.getHttpMethod(),
                                        entry.getRequestUri(),
                                        entry.getClientIp(),
                                        entry.getDetail(),
                                        entry.getCreatedAt()))
                .toList();
    }

    private void saveEntry(
            UUID warehouseId,
            String actor,
            String action,
            String outcome,
            String httpMethod,
            String requestUri,
            String clientIp,
            String userAgent,
            String detail) {
        try {
            WarehouseSecurityAuditLog entry =
                    WarehouseSecurityAuditLog.builder()
                            .warehouseId(warehouseId)
                            .actor(truncate(nonBlank(actor, "anonymous"), 254))
                            .action(truncate(nonBlank(action, "UNKNOWN"), 64))
                            .outcome(truncate(nonBlank(outcome, "ALLOW"), 16))
                            .httpMethod(truncate(httpMethod, 12))
                            .requestUri(truncate(requestUri, 300))
                            .clientIp(truncate(clientIp, 64))
                            .userAgent(truncate(userAgent, 300))
                            .detail(truncate(detail, 1000))
                            .build();
            repository.save(entry);
        } catch (Exception ex) {
            log.warn(
                    "Failed to persist warehouse security audit log [action={}, warehouseId={}]: {}",
                    action,
                    warehouseId,
                    ex.getMessage());
        }
    }

    private HttpServletRequest currentRequest() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        if (attrs instanceof ServletRequestAttributes servletAttrs) {
            return servletAttrs.getRequest();
        }
        return null;
    }

    private String extractClientIp(HttpServletRequest request) {
        if (request == null) return null;
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            int comma = xff.indexOf(',');
            String first = (comma >= 0 ? xff.substring(0, comma) : xff).trim();
            if (!first.isEmpty()) return first;
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }

    private String nonBlank(String value, String fallback) {
        return value != null && !value.isBlank() ? value.trim() : fallback;
    }

    private String truncate(String value, int maxLen) {
        if (value == null) return null;
        return value.length() <= maxLen ? value : value.substring(0, maxLen);
    }
}
