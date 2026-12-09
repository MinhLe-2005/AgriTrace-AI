package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.UserWishlistItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface UserWishlistRepository extends JpaRepository<UserWishlistItem, Long> {
    List<UserWishlistItem> findByUserEmailIgnoreCaseOrderByCreatedAtDesc(String userEmail);
    Optional<UserWishlistItem> findByUserEmailIgnoreCaseAndProductId(String userEmail, String productId);
    void deleteByUserEmailIgnoreCaseAndProductId(String userEmail, String productId);
}
