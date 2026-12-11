package com.example.myfullstackapp.dto.warehouse;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record WarehouseResponse(
        UUID id,
        String code,
        String name,
        String region,
        String province,
        String warehouseType,
        String contactPhone,
        String location,
        UUID managerId,
        String managerName,
        BigDecimal capacityTons,
        BigDecimal tempTargetC,
        BigDecimal humidityTarget,
        boolean active,
        Instant createdAt) {

    public WarehouseResponse(
            UUID id,
            String name,
            String location,
            UUID managerId,
            BigDecimal capacityTons,
            BigDecimal tempTargetC,
            BigDecimal humidityTarget,
            boolean active,
            Instant createdAt) {
        this(
                id,
                null,
                name,
                null,
                null,
                "COLD_HUB",
                null,
                location,
                managerId,
                null,
                capacityTons,
                tempTargetC,
                humidityTarget,
                active,
                createdAt);
    }
}
