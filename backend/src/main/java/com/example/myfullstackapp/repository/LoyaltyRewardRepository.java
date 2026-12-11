package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.LoyaltyReward;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface LoyaltyRewardRepository extends JpaRepository<LoyaltyReward, Long> {
    List<LoyaltyReward> findByActiveTrueOrderByPointsCostAsc();
    List<LoyaltyReward> findAllByOrderByPointsCostAsc();
    boolean existsByCodePrefixIgnoreCase(String codePrefix);
    Optional<LoyaltyReward> findByCodePrefixIgnoreCase(String codePrefix);
}
