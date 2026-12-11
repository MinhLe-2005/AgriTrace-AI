package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Receive a delivery by either shipment code or a previously generated QR value. */
public record ReceiveGoodsRequest(
        @Size(max = 64) String shipmentCode,
        @Size(max = 255) String qrCode,
        @NotBlank @Size(max = 128) String receiverName,
        @Size(max = 32) String receiverPhone,
        @Size(max = 2000) String note,
        @ValidShipmentTimestamp String receivedAt,
        @Size(max = ShipmentValidation.MAX_PROOF_PHOTO_LENGTH, message = "Ảnh biên nhận sau nén quá lớn") String proofPhotoUrl
) {
    public ReceiveGoodsRequest(
            String shipmentCode,
            String qrCode,
            String receiverName,
            String receiverPhone,
            String note,
            String receivedAt
    ) {
        this(shipmentCode, qrCode, receiverName, receiverPhone, note, receivedAt, null);
    }

    @AssertTrue(message = "Định dạng ảnh biên nhận không hợp lệ")
    public boolean isProofPhotoUrlValid() {
        return ShipmentValidation.isValidProofPhotoUrlOrDataUri(proofPhotoUrl);
    }
}
