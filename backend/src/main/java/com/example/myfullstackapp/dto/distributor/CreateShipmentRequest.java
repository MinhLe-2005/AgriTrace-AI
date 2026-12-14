package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record CreateShipmentRequest(
        @Size(max = 64) String shipmentCode,
        List<@Size(max = 64) String> orderCodes,
        @NotBlank @Size(max = 128) String driverName,
        @Size(max = 32) String driverPhone,
        @NotBlank @Size(max = 64) String vehicleNumber,
        @Size(max = 255) String origin,
        @Size(max = 255) String destination,
        @NotBlank @Size(max = 500) String productSummary,
        @Size(max = 64) String lotCode,
        @DecimalMin(value = ShipmentValidation.MIN_TEMPERATURE_C, message = "Nhiệt độ phải từ -30 đến 40°C")
        @DecimalMax(value = ShipmentValidation.MAX_TEMPERATURE_C, message = "Nhiệt độ phải từ -30 đến 40°C") Double temperatureC,
        @ValidShipmentTimestamp String dispatchTime,
        @ValidShipmentTimestamp String estimatedArrival,
        @Email @Size(max = 254) String distributorEmail,
        UUID destinationWarehouseId,
        @DecimalMin("0.001") @Digits(integer = 13, fraction = 3) BigDecimal plannedQuantityKg,
        UUID originWarehouseId,
        List<@Valid CreateShipmentItemRequest> items
) {
    public CreateShipmentRequest(String shipmentCode, List<String> orderCodes, String driverName,
            String driverPhone, String vehicleNumber, String origin, String destination, String productSummary,
            String lotCode, Double temperatureC, String dispatchTime, String estimatedArrival, String distributorEmail) {
        this(shipmentCode, orderCodes, driverName, driverPhone, vehicleNumber, origin, destination, productSummary,
                lotCode, temperatureC, dispatchTime, estimatedArrival, distributorEmail, null, null, null, null);
    }

    public CreateShipmentRequest(String shipmentCode, List<String> orderCodes, String driverName,
            String driverPhone, String vehicleNumber, String origin, String destination, String productSummary,
            String lotCode, Double temperatureC, String dispatchTime, String estimatedArrival, String distributorEmail,
            UUID destinationWarehouseId, BigDecimal plannedQuantityKg) {
        this(shipmentCode, orderCodes, driverName, driverPhone, vehicleNumber, origin, destination, productSummary,
                lotCode, temperatureC, dispatchTime, estimatedArrival, distributorEmail,
                destinationWarehouseId, plannedQuantityKg, null, null);
    }

    public CreateShipmentRequest(String shipmentCode, List<String> orderCodes, String driverName,
            String driverPhone, String vehicleNumber, String origin, String destination, String productSummary,
            String lotCode, Double temperatureC, String dispatchTime, String estimatedArrival, String distributorEmail,
            UUID destinationWarehouseId, BigDecimal plannedQuantityKg, UUID originWarehouseId) {
        this(shipmentCode, orderCodes, driverName, driverPhone, vehicleNumber, origin, destination, productSummary,
                lotCode, temperatureC, dispatchTime, estimatedArrival, distributorEmail,
                destinationWarehouseId, plannedQuantityKg, originWarehouseId, null);
    }
}
