package com.example.myfullstackapp.dto.distributor;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public record OrderFulfillmentResponse(
        String orderCode,
        String orderStatus,
        List<OrderItemFulfillment> items
) {
    public record OrderItemFulfillment(
            Long orderItemId,
            String productId,
            String productName,
            BigDecimal orderedQuantity,
            BigDecimal allocatedQuantity,
            BigDecimal inTransitQuantity,
            BigDecimal deliveredQuantity,
            BigDecimal damagedQuantity,
            BigDecimal remainingQuantity,
            String fulfillmentStatus,
            List<ShipmentAllocationSummary> shipments
    ) { }

    public record ShipmentAllocationSummary(
            Long shipmentItemId,
            String shipmentCode,
            String shipmentStatus,
            String itemStatus,
            String lotCode,
            String qrCode,
            BigDecimal plannedQuantity,
            BigDecimal receivedQuantity,
            BigDecimal damagedQuantity,
            String unit,
            Instant actualArrival
    ) { }
}

