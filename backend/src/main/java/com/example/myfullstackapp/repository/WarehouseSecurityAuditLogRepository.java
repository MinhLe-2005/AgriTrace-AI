package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.WarehouseSecurityAuditLog;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface WarehouseSecurityAuditLogRepository
        extends JpaRepository<WarehouseSecurityAuditLog, UUID> {
    List<WarehouseSecurityAuditLog> findTop100ByWarehouseIdOrderByCreatedAtDesc(UUID warehouseId);
}
