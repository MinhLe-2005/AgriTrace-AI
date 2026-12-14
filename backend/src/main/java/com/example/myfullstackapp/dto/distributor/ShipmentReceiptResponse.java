package com.example.myfullstackapp.dto.distributor;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record ShipmentReceiptResponse(
        String receiverName,
        String receiverPhone,
        String note,
        String qrValue,
        Instant receivedAt,
        String proofPhotoUrl,
        List<OutboundDocumentTrace> outboundDocuments
) {
    public record OutboundDocumentTrace(
            UUID documentId,
            UUID reservationId,
            UUID warehouseId,
            String status,
            String handoverReference,
            Instant handedOverAt,
            List<Long> shipmentItemIds
    ) { }

    public ShipmentReceiptResponse(
            String receiverName,
            String receiverPhone,
            String note,
            String qrValue,
            Instant receivedAt
    ) {
        this(receiverName, receiverPhone, note, qrValue, receivedAt, null, List.of());
    }

    public ShipmentReceiptResponse(
            String receiverName,
            String receiverPhone,
            String note,
            String qrValue,
            Instant receivedAt,
            String proofPhotoUrl
    ) {
        this(receiverName, receiverPhone, note, qrValue, receivedAt, proofPhotoUrl, List.of());
    }
}
