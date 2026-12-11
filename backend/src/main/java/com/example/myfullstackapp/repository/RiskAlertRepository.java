package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.RiskAlert;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.*;

public interface RiskAlertRepository extends JpaRepository<RiskAlert, UUID> {
    List<RiskAlert> findByWarehouseIdOrderByUpdatedAtDesc(UUID warehouseId);

    List<RiskAlert> findByWarehouseIdAndStatusNotOrderByUpdatedAtDesc(UUID warehouseId, String status);

    List<RiskAlert> findByWarehouseIdInAndStatusNotOrderByUpdatedAtDesc(
            Collection<UUID> warehouseIds, String status);

    Optional<RiskAlert> findByWarehouseIdAndFingerprint(UUID warehouseId, String fingerprint);

    List<RiskAlert> findByWarehouseIdAndFingerprintStartingWithAndStatusNot(
            UUID warehouseId, String prefix, String status);

    Optional<RiskAlert> findByIdAndWarehouseId(UUID id, UUID warehouseId);
}
