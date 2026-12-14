package com.example.myfullstackapp.dto.distributor;

import java.math.BigDecimal;

public record DistributorProductResponse(
        String productId,
        String productName,
        String lotCode,
        String shipmentCode,
        String orderCode,
        String fulfillmentStatus,
        String itemStatus,
        String storageTemperature,
        String expiryDate,
        String sourceWarehouse,
        String traceabilityUrl,
        String origin,
        String cert,
        BigDecimal plannedQuantity,
        String unit
) { }

