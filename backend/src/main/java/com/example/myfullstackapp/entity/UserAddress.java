package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "agri_user_addresses")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserAddress {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_email", nullable = false, length = 254)
    private String userEmail;

    @Column(nullable = false, length = 80)
    private String label;

    @Column(nullable = false, length = 128)
    private String receiverName;

    @Column(nullable = false, length = 32)
    private String receiverPhone;

    @Column(nullable = false, length = 255)
    private String address;

    @Builder.Default
    @Column(name = "is_default", nullable = false)
    private boolean isDefault = false;

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
