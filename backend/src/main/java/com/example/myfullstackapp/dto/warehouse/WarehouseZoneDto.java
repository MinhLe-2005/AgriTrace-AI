package com.example.myfullstackapp.dto.warehouse;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public final class WarehouseZoneDto {
    private WarehouseZoneDto() {}

    public record ZoneCreateRequest(
            @NotBlank @Size(max = 40) @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9_-]*") String code,
            @NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 30) String zoneType,
            @DecimalMin("0.01") @Digits(integer = 8, fraction = 2) BigDecimal capacityTons,
            @NotNull @DecimalMin("-99.9") @DecimalMax("99.9") @Digits(integer = 3, fraction = 1)
                    BigDecimal tempMinC,
            @NotNull @DecimalMin("-99.9") @DecimalMax("99.9") @Digits(integer = 3, fraction = 1)
                    BigDecimal tempMaxC,
            @NotNull @DecimalMin("0.0") @DecimalMax("100.0") @Digits(integer = 3, fraction = 1)
                    BigDecimal humidityMin,
            @NotNull @DecimalMin("0.0") @DecimalMax("100.0") @Digits(integer = 3, fraction = 1)
                    BigDecimal humidityMax,
            @Size(max = 16) String colorHex,
            @Size(max = 300) String description) {}

    public record ZoneUpdateRequest(
            @NotBlank @Size(max = 40) @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9_-]*") String code,
            @NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 30) String zoneType,
            @DecimalMin("0.01") @Digits(integer = 8, fraction = 2) BigDecimal capacityTons,
            @NotNull @DecimalMin("-99.9") @DecimalMax("99.9") @Digits(integer = 3, fraction = 1)
                    BigDecimal tempMinC,
            @NotNull @DecimalMin("-99.9") @DecimalMax("99.9") @Digits(integer = 3, fraction = 1)
                    BigDecimal tempMaxC,
            @NotNull @DecimalMin("0.0") @DecimalMax("100.0") @Digits(integer = 3, fraction = 1)
                    BigDecimal humidityMin,
            @NotNull @DecimalMin("0.0") @DecimalMax("100.0") @Digits(integer = 3, fraction = 1)
                    BigDecimal humidityMax,
            @Size(max = 16) String colorHex,
            @Size(max = 300) String description) {}

    public record ZoneResponse(
            UUID id,
            UUID warehouseId,
            String code,
            String name,
            String zoneType,
            BigDecimal capacityTons,
            BigDecimal tempMinC,
            BigDecimal tempMaxC,
            BigDecimal humidityMin,
            BigDecimal humidityMax,
            String colorHex,
            String description,
            boolean active,
            int locationCount,
            int activeLocationCount,
            BigDecimal allocatedCapacityTons,
            BigDecimal onHandKg,
            BigDecimal reservedKg,
            BigDecimal availableKg,
            BigDecimal occupancyPercent,
            Instant createdAt,
            Instant updatedAt) {}
}
