package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.WarehouseUserAssignment;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WarehouseUserAssignmentRepository
        extends JpaRepository<WarehouseUserAssignment, UUID> {
    List<WarehouseUserAssignment> findByUserId(UUID userId);

    List<WarehouseUserAssignment> findByWarehouseIdOrderByCreatedAtAsc(UUID warehouseId);

    Optional<WarehouseUserAssignment> findByUserIdAndWarehouseId(UUID userId, UUID warehouseId);

    void deleteByUserIdAndWarehouseId(UUID userId, UUID warehouseId);
}
