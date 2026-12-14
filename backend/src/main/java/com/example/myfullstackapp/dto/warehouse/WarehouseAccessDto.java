package com.example.myfullstackapp.dto.warehouse;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class WarehouseAccessDto {
    private WarehouseAccessDto() {}

    public record AssignmentRequest(
            @NotNull UUID userId,
            @NotBlank @Pattern(regexp = "MANAGER|OPERATOR|VIEWER") String accessRole) {}

    public record AssignmentView(
            UUID id,
            UUID warehouseId,
            UUID userId,
            String fullName,
            String email,
            String accessRole,
            String assignedBy,
            Instant createdAt) {}

    public record WarehouseGrant(
            UUID warehouseId,
            String warehouseCode,
            String warehouseName,
            String region,
            String accessRole) {}

    public record MyWarehouseAccessResponse(
            String scopeMode, boolean canCreateWarehouse, List<WarehouseGrant> grants) {}

    public record SecurityAuditLogView(
            UUID id,
            UUID warehouseId,
            String actor,
            String action,
            String outcome,
            String httpMethod,
            String requestUri,
            String clientIp,
            String detail,
            Instant createdAt) {}
}
