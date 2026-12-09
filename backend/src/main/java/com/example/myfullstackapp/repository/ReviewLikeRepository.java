package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.ReviewLike;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ReviewLikeRepository extends JpaRepository<ReviewLike, Long> {
    List<ReviewLike> findByUserEmailIgnoreCase(String userEmail);
    boolean existsByReviewIdAndUserEmailIgnoreCase(Long reviewId, String userEmail);
    Optional<ReviewLike> findByReviewIdAndUserEmailIgnoreCase(Long reviewId, String userEmail);
}
