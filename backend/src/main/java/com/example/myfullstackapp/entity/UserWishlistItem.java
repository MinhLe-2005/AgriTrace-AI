package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(
        name = "agri_user_wishlist",
        uniqueConstraints = @UniqueConstraint(columnNames = {"user_email", "product_id"})
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserWishlistItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_email", nullable = false, length = 254)
    private String userEmail;

    @Column(name = "product_id", nullable = false, length = 64)
    private String productId;

    @Column(nullable = false, length = 255)
    private String productName;

    @Builder.Default
    private Long price = 0L;

    private Long oldPrice;

    @Column(length = 64)
    private String unit;

    @Column(length = 255)
    private String farm;

    @Column(length = 255)
    private String origin;

    @Column(length = 128)
    private String cert;

    @Column(length = 500)
    private String image;

    @Column(length = 64)
    private String batchCode;

    private Integer stockLeft;

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
