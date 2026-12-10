package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ReceiveShipmentRequest(
        @NotBlank @Size(max = 128) String receiverName,
        @Size(max = 32) String receiverPhone,
        @Size(max = 2000) String note,
        @Size(max = 255) String qrValue,
        @ValidShipmentTimestamp String receivedAt,
        @Size(max = ShipmentValidation.MAX_PROOF_PHOTO_LENGTH, message = "Ảnh biên nhận sau nén quá lớn") String proofPhotoUrl
) {
    public ReceiveShipmentRequest(
            String receiverName,
            String receiverPhone,
            String note,
            String qrValue,
            String receivedAt
    ) {
        this(receiverName, receiverPhone, note, qrValue, receivedAt, null);
    }

    @AssertTrue(message = "Định dạng ảnh biên nhận không hợp lệ")
    public boolean isProofPhotoUrlValid() {
        return ShipmentValidation.isValidProofPhotoUrlOrDataUri(proofPhotoUrl);
    }
}
