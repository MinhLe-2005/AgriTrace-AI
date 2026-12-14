package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.UUID;

/**
 * Allocation of a single OrderItem to a Shipment backed by a warehouse
 * reservation or outbound document line (never a raw user-typed lot code).
 */
public record CreateShipmentItemRequest(
        @NotNull(message = "Thiếu orderItemId") Long orderItemId,
        @NotNull(message = "Thiếu kho nguồn") UUID sourceWarehouseId,
        UUID outboundDocumentLineId,
        UUID reservationId,
        @Size(max = 64) String lotCode,
        @Size(max = 255) String qrCode,
        @NotNull(message = "Thiếu số lượng phân bổ")
        @DecimalMin(value = "0.001", message = "Số lượng phân bổ phải lớn hơn 0")
        @Digits(integer = 13, fraction = 3) BigDecimal plannedQuantity,
        @Size(max = 32) String unit
) { }

