package com.example.myfullstackapp.dto.warehouse;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.util.UUID;

public record WarehouseUpdateRequest(
        @NotBlank @Size(max = 150) String name,
        @NotBlank @Size(max = 200) String location,
        UUID managerId,
        @NotNull @DecimalMin("0.01") @Digits(integer = 8, fraction = 2) BigDecimal capacityTons,
        @NotNull @DecimalMin("-999.9") @DecimalMax("999.9") @Digits(integer = 3, fraction = 1)
                BigDecimal tempTargetC,
        @NotNull @DecimalMin("0.0") @DecimalMax("100.0") @Digits(integer = 3, fraction = 1)
                BigDecimal humidityTarget,
        @Size(max = 40) @Pattern(regexp = "|[A-Za-z0-9][A-Za-z0-9_-]*") String code,
        @Size(max = 60) String region,
        @Size(max = 100) String province,
        @Size(max = 30) String warehouseType,
        @Size(max = 30) String contactPhone) {

    public WarehouseUpdateRequest(
            String name,
            String location,
            UUID managerId,
            BigDecimal capacityTons,
            BigDecimal tempTargetC,
            BigDecimal humidityTarget) {
        this(
                name,
                location,
                managerId,
                capacityTons,
                tempTargetC,
                humidityTarget,
                null,
                null,
                null,
                null,
                null);
    }
}
