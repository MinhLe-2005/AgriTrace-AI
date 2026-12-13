package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.CodReconciliation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CodReconciliationRepository extends JpaRepository<CodReconciliation, Long> {
    Optional<CodReconciliation> findByOrderIdAndShipmentId(Long orderId, Long shipmentId);

    List<CodReconciliation> findByShipmentIdInOrderByCreatedAtDesc(List<Long> shipmentIds);

    List<CodReconciliation> findByOrderIdOrderByCreatedAtDesc(Long orderId);
}

