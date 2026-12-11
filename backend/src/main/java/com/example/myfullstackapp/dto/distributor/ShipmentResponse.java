package com.example.myfullstackapp.dto.distributor;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record ShipmentResponse(
        Long id,
        String shipmentCode,
        List<String> orderCodes,
        String driverName,
        String driverPhone,
        String vehicleNumber,
        String origin,
        String destination,
        String productSummary,
        String lotCode,
        Double temperatureC,
        String status,
        Instant dispatchTime,
        Instant estimatedArrival,
        Instant actualArrival,
        Instant createdAt,
        List<TrackingEventResponse> trackingEvents,
        ShipmentReceiptResponse receipt,
        Map<String, OrderWarehousePreparation> warehousePreparation,
        UUID originWarehouseId,
        UUID destinationWarehouseId,
        BigDecimal plannedQuantityKg,
        BigDecimal receivedQuantityKg
) {
    public ShipmentResponse(
            Long id,
            String shipmentCode,
            List<String> orderCodes,
            String driverName,
            String driverPhone,
            String vehicleNumber,
            String origin,
            String destination,
            String productSummary,
            String lotCode,
            Double temperatureC,
            String status,
            Instant dispatchTime,
            Instant estimatedArrival,
            Instant actualArrival,
            Instant createdAt,
            List<TrackingEventResponse> trackingEvents,
            ShipmentReceiptResponse receipt,
            Map<String, OrderWarehousePreparation> warehousePreparation,
            UUID destinationWarehouseId,
            BigDecimal plannedQuantityKg,
            BigDecimal receivedQuantityKg) {
        this(
                id, shipmentCode, orderCodes, driverName, driverPhone, vehicleNumber,
                origin, destination, productSummary, lotCode, temperatureC, status,
                dispatchTime, estimatedArrival, actualArrival, createdAt, trackingEvents,
                receipt, warehousePreparation, null, destinationWarehouseId,
                plannedQuantityKg, receivedQuantityKg);
    }
}
