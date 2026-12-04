package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.FarmerStockMovement;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface FarmerStockMovementRepository extends JpaRepository<FarmerStockMovement, UUID> {
    List<FarmerStockMovement> findTop50ByLotIdInOrderByOccurredAtDesc(Collection<Long> lotIds);
    List<FarmerStockMovement> findByOrderCodeIgnoreCaseAndType(String orderCode, String type);
}
