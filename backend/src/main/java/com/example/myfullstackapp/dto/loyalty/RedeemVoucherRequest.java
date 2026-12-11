package com.example.myfullstackapp.dto.loyalty;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RedeemVoucherRequest {

    private Long rewardId;

    private Integer pointsCost;

    @Size(max = 32)
    private String voucherType;

    @Size(max = 150)
    private String title;

    private String userEmail;
}
