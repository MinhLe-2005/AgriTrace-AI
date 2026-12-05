package com.example.myfullstackapp.service;

/**
 * Published after Distributor shipment lifecycle or tracking updates so Farmer harvest lots
 * and QR traceability timelines stay synchronized in real time.
 */
public record DistributorLotSyncEvent(
        String lotCode,
        String shipmentCode,
        String status,
        String driverName,
        String vehicleNumber,
        String origin,
        String destination,
        String location,
        Double temperatureC,
        Double humidityPercent,
        String note,
        String actor,
        boolean customerDelivery
) {
}
