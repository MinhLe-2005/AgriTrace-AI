package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public record ReceiveShipmentRequest(
        @NotBlank @Size(max = 128) String receiverName,
        @Size(max = 32) String receiverPhone,
        @Size(max = 2000) String note,
        @Size(max = 255) String qrValue,
        @ValidShipmentTimestamp String receivedAt,
        @Size(max = ShipmentValidation.MAX_PROOF_PHOTO_LENGTH, message = "Ảnh biên nhận sau nén quá lớn") String proofPhotoUrl,
        List<@Valid ReceiveShipmentItemInput> items
) {
    public record ReceiveShipmentItemInput(
            @NotNull Long shipmentItemId,
            @NotNull @DecimalMin("0.000") @Digits(integer = 13, fraction = 3) BigDecimal receivedQuantity,
            @DecimalMin("0.000") @Digits(integer = 13, fraction = 3) BigDecimal damagedQuantity,
            @Size(max = 32) String itemStatus,
            @Size(max = 1000) String issueNote
    ) { }

    public ReceiveShipmentRequest(
            String receiverName,
            String receiverPhone,
            String note,
            String qrValue,
            String receivedAt
    ) {
        this(receiverName, receiverPhone, note, qrValue, receivedAt, null, null);
    }

    public ReceiveShipmentRequest(
            String receiverName,
            String receiverPhone,
            String note,
            String qrValue,
            String receivedAt,
            String proofPhotoUrl
    ) {
        this(receiverName, receiverPhone, note, qrValue, receivedAt, proofPhotoUrl, null);
    }

    @AssertTrue(message = "Định dạng ảnh biên nhận không hợp lệ")
    public boolean isProofPhotoUrlValid() {
        return ShipmentValidation.isValidProofPhotoUrlOrDataUri(proofPhotoUrl);
    }
}
