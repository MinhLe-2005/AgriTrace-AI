package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(
        name = "agri_review_likes",
        uniqueConstraints = @UniqueConstraint(columnNames = {"review_id", "user_email"})
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ReviewLike {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "review_id", nullable = false)
    private Long reviewId;

    @Column(name = "user_email", nullable = false, length = 254)
    private String userEmail;

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
