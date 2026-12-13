package com.example.myfullstackapp.dto.distributor;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record ShipmentItemResponse(
        Long shipmentItemId,
        Long orderId,
        String orderCode,
        Long orderItemId,
        String productId,
        String productName,
        UUID sourceWarehouseId,
        String sourceWarehouseName,
        String lotCode,
        String qrCode,
        String scannedQrCode,
        BigDecimal plannedQuantity,
        BigDecimal receivedQuantity,
        BigDecimal damagedQuantity,
        BigDecimal returnedQuantity,
        String unit,
        String itemStatus,
        String issueNote,
        String proofPhotoUrl,
        Instant receivedAt,
        String temperatureRequirement,
        String traceabilityUrl,
        UUID outboundDocumentId,
        UUID outboundDocumentLineId,
        UUID reservationId,
        String handoverReference,
        Instant handedOverAt
) { }
