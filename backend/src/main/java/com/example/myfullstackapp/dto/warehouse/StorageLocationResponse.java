package com.example.myfullstackapp.dto.warehouse;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record StorageLocationResponse(
        UUID id,
        UUID warehouseId,
        UUID zoneId,
        String zoneCode,
        String zoneName,
        String zoneType,
        String zoneColorHex,
        String code,
        String name,
        BigDecimal capacityTons,
        BigDecimal tempTargetC,
        BigDecimal humidityTarget,
        boolean active,
        Instant createdAt,
        Instant updatedAt) {

    public StorageLocationResponse(
            UUID id,
            UUID warehouseId,
            String code,
            String name,
            BigDecimal capacityTons,
            BigDecimal tempTargetC,
            BigDecimal humidityTarget,
            boolean active,
            Instant createdAt,
            Instant updatedAt) {
        this(
                id,
                warehouseId,
                null,
                null,
                null,
                null,
                null,
                code,
                name,
                capacityTons,
                tempTargetC,
                humidityTarget,
                active,
                createdAt,
                updatedAt);
    }
}
