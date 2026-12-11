package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "loyalty_rewards")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class LoyaltyReward {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "code_prefix", nullable = false, unique = true, length = 24)
    private String codePrefix;

    @Column(nullable = false, length = 150)
    private String title;

    @Column(length = 300)
    private String description;

    @Column(length = 40)
    private String tag;

    @Column(name = "points_cost", nullable = false)
    private Integer pointsCost;

    /** Mức giảm: số tiền VNĐ (VD: "10000", "25000") hoặc phần trăm (VD: "15%"). */
    @Column(nullable = false, length = 32)
    private String discount;

    @Column(name = "min_order", length = 32)
    @Builder.Default
    private String minOrder = "0";

    /** Hạng hội viên tối thiểu để đổi gói: BRONZE, SILVER, GOLD, DIAMOND. */
    @Column(name = "min_tier", nullable = false, length = 20)
    @Builder.Default
    private String minTier = "BRONZE";

    @Column(name = "valid_days", nullable = false)
    @Builder.Default
    private Integer validDays = 30;

    /** DISCOUNT hoặc FREESHIP. */
    @Column(name = "reward_type", nullable = false, length = 20)
    @Builder.Default
    private String rewardType = "DISCOUNT";

    @Column(nullable = false)
    @Builder.Default
    private Boolean active = true;

    @Column(name = "created_at", nullable = false)
    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(name = "updated_at", nullable = false)
    @Builder.Default
    private LocalDateTime updatedAt = LocalDateTime.now();
}
