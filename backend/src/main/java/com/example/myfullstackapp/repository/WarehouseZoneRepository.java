package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.WarehouseZone;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WarehouseZoneRepository extends JpaRepository<WarehouseZone, UUID> {
    List<WarehouseZone> findByWarehouseIdOrderByCodeAsc(UUID warehouseId);

    List<WarehouseZone> findByWarehouseIdInOrderByCodeAsc(Iterable<UUID> warehouseIds);

    Optional<WarehouseZone> findByIdAndWarehouseId(UUID id, UUID warehouseId);

    boolean existsByWarehouseIdAndCode(UUID warehouseId, String code);

    boolean existsByWarehouseIdAndCodeAndIdNot(UUID warehouseId, String code, UUID id);
}
