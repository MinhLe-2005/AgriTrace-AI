package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

public record GenerateQrCodeRequest(
        @NotBlank @Size(max = 64) String batchCode,
        @Size(max = 64) String shipmentCode,
        @Size(max = 64) String productId,
        Long shipmentItemId,
        Instant expiresAt
) {
    public GenerateQrCodeRequest(String batchCode, String shipmentCode, String productId) {
        this(batchCode, shipmentCode, productId, null, null);
    }
}
