package com.example.myfullstackapp.dto.distributor;

import java.time.Instant;

public record ShipmentReceiptResponse(
        String receiverName,
        String receiverPhone,
        String note,
        String qrValue,
        Instant receivedAt,
        String proofPhotoUrl
) {
    public ShipmentReceiptResponse(
            String receiverName,
            String receiverPhone,
            String note,
            String qrValue,
            Instant receivedAt
    ) {
        this(receiverName, receiverPhone, note, qrValue, receivedAt, null);
    }
}
