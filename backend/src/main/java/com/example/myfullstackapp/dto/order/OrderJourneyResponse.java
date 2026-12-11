package com.example.myfullstackapp.dto.order;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * Cross-role cold-chain journey snapshot for a customer order:
 * Farmer (Farm & Certifications) -> Warehouse (FEFO Storage & IoT Sensor) -> Distributor (Shipment & Live Stops).
 */
public record OrderJourneyResponse(
        String orderCode,
        String orderStatus,
        String lotCode,
        FarmStage farm,
        WarehouseStage warehouse,
        DistributorStage distributor
) {
    public record CertificateSummary(
            String certNumber,
            String name,
            String expiryDate,
            String status
    ) {}

    public record FarmStage(
            String farmCode,
            String farmName,
            String owner,
            String province,
            String address,
            Double areaHectares,
            String certStandard,
            String verificationStatus,
            Double rating,
            List<CertificateSummary> certificates
    ) {}

    public record WarehouseStage(
            String preparationStatus,
            String warehouseName,
            String warehouseLocation,
            BigDecimal targetTempC,
            BigDecimal latestSensorTempC,
            BigDecimal latestSensorHumidity,
            Instant latestSensorRecordedAt,
            List<String> lotSummaries
    ) {}

    public record TrackingStop(
            String location,
            Double temperatureC,
            Double humidityPercent,
            Double latitude,
            Double longitude,
            String status,
            String note,
            Instant eventTime,
            String proofPhotoUrl
    ) {
        public TrackingStop(
                String location,
                Double temperatureC,
                Double humidityPercent,
                Double latitude,
                Double longitude,
                String status,
                String note,
                Instant eventTime
        ) {
            this(location, temperatureC, humidityPercent, latitude, longitude, status, note, eventTime, null);
        }
    }

    public record DistributorStage(
            String shipmentCode,
            String status,
            String driverName,
            String driverPhone,
            String vehicleNumber,
            String origin,
            String destination,
            Double temperatureC,
            Instant dispatchTime,
            Instant estimatedArrival,
            Instant actualArrival,
            List<TrackingStop> trackingEvents,
            String deliveryProofPhotoUrl
    ) {
        public DistributorStage(
                String shipmentCode,
                String status,
                String driverName,
                String driverPhone,
                String vehicleNumber,
                String origin,
                String destination,
                Double temperatureC,
                Instant dispatchTime,
                Instant estimatedArrival,
                Instant actualArrival,
                List<TrackingStop> trackingEvents
        ) {
            this(shipmentCode, status, driverName, driverPhone, vehicleNumber, origin, destination, temperatureC, dispatchTime, estimatedArrival, actualArrival, trackingEvents, null);
        }
    }
}
