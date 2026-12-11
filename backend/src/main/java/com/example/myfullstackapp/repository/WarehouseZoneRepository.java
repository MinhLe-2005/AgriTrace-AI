package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.WarehouseZone;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WarehouseZoneRepository extends JpaRepository<WarehouseZone, UUID> {
    List<WarehouseZone> findByWarehouseIdOrderByCodeAsc(UUID warehouseId);

    List<WarehouseZone> findByWarehouseIdInOrderByCodeAsc(Collection<UUID> warehouseIds);

    Optional<WarehouseZone> findByIdAndWarehouseId(UUID id, UUID warehouseId);

    boolean existsByWarehouseIdAndCode(UUID warehouseId, String code);

    boolean existsByWarehouseIdAndCodeAndIdNot(UUID warehouseId, String code, UUID id);

    @Query(
            "select coalesce(sum(z.capacityTons), 0) from WarehouseZone z where z.warehouse.id ="
                    + " :warehouseId and z.active = true and z.capacityTons is not null")
    BigDecimal sumActiveCapacityTonsByWarehouseId(@Param("warehouseId") UUID warehouseId);

    @Query(
            "select coalesce(sum(z.capacityTons), 0) from WarehouseZone z where z.warehouse.id ="
                    + " :warehouseId and z.active = true and z.capacityTons is not null and z.id <>"
                    + " :excludeZoneId")
    BigDecimal sumActiveCapacityTonsByWarehouseIdExcluding(
            @Param("warehouseId") UUID warehouseId, @Param("excludeZoneId") UUID excludeZoneId);
}
