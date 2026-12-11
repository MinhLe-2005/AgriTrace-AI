package com.example.myfullstackapp.dto.distributor;

import java.time.Instant;

public record TrackingEventResponse(
        Long id,
        String location,
        Double temperatureC,
        Double humidityPercent,
        Double latitude,
        Double longitude,
        Double accuracyMeters,
        String status,
        String note,
        Instant eventTime,
        String proofPhotoUrl
) {
    public TrackingEventResponse(
            Long id,
            String location,
            Double temperatureC,
            Double humidityPercent,
            Double latitude,
            Double longitude,
            Double accuracyMeters,
            String status,
            String note,
            Instant eventTime
    ) {
        this(id, location, temperatureC, humidityPercent, latitude, longitude, accuracyMeters, status, note, eventTime, null);
    }
}
