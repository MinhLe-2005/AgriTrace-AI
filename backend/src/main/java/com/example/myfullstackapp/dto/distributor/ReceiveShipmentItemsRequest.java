package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public record ReceiveShipmentItemsRequest(
        @NotBlank(message = "Vui lòng nhập tên người nhận") @Size(max = 128) String receiverName,
        @Size(max = 32) String receiverPhone,
        @ValidShipmentTimestamp String receivedAt,
        @Size(max = 2000) String note,
        @Size(max = ShipmentValidation.MAX_PROOF_PHOTO_LENGTH, message = "Ảnh biên nhận sau nén quá lớn") String proofPhotoUrl,
        @NotEmpty(message = "Phải kiểm đếm ít nhất 1 dòng hàng") List<@Valid ReceiveItemLine> items
) {
    public record ReceiveItemLine(
            @NotNull(message = "Thiếu shipmentItemId") Long shipmentItemId,
            @Size(max = 255) String scannedQrCode,
            @NotNull(message = "Thiếu số thực nhận") @DecimalMin("0.000") @Digits(integer = 13, fraction = 3) BigDecimal receivedQuantity,
            @DecimalMin("0.000") @Digits(integer = 13, fraction = 3) BigDecimal damagedQuantity,
            @Size(max = 32) String itemStatus,
            @Size(max = 1000) String issueNote,
            @Size(max = ShipmentValidation.MAX_PROOF_PHOTO_LENGTH, message = "Ảnh bằng chứng quá lớn") String proofPhotoUrl
    ) {
        @AssertTrue(message = "Định dạng ảnh bằng chứng dòng hàng không hợp lệ")
        public boolean isProofPhotoUrlValid() {
            return ShipmentValidation.isValidProofPhotoUrlOrDataUri(proofPhotoUrl);
        }
    }

    @AssertTrue(message = "Định dạng ảnh biên nhận không hợp lệ")
    public boolean isProofPhotoUrlValid() {
        return ShipmentValidation.isValidProofPhotoUrlOrDataUri(proofPhotoUrl);
    }
}

