package com.example.myfullstackapp.dto.loyalty;

import jakarta.validation.constraints.*;
import lombok.Data;

@Data
public class LoyaltyRewardRequest {

    @NotBlank(message = "Tiền tố mã không được để trống")
    @Size(max = 20, message = "Tiền tố mã tối đa 20 ký tự")
    @Pattern(regexp = "^[A-Za-z0-9_-]+$", message = "Tiền tố mã chỉ gồm chữ, số, '-' hoặc '_'")
    private String codePrefix;

    @NotBlank(message = "Tên gói đổi điểm không được để trống")
    @Size(max = 150)
    private String title;

    @Size(max = 300)
    private String description;

    @Size(max = 40)
    private String tag;

    @NotNull(message = "Số điểm cần đổi không được để trống")
    @Min(value = 10, message = "Số điểm đổi tối thiểu là 10 điểm")
    @Max(value = 100000, message = "Số điểm đổi tối đa 100.000 điểm")
    private Integer pointsCost;

    @NotBlank(message = "Mức giảm không được để trống")
    @Size(max = 32)
    private String discount;

    @Size(max = 32)
    private String minOrder;

    @Size(max = 20)
    private String minTier; // BRONZE, SILVER, GOLD, DIAMOND

    @Min(value = 1, message = "Hạn sử dụng tối thiểu 1 ngày")
    @Max(value = 365, message = "Hạn sử dụng tối đa 365 ngày")
    private Integer validDays;

    @Size(max = 20)
    private String rewardType; // DISCOUNT, FREESHIP

    private Boolean active;
}
