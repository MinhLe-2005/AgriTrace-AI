package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.ColdChainIncident;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ColdChainIncidentRepository extends JpaRepository<ColdChainIncident, Long> {
    Optional<ColdChainIncident> findByShipmentItemId(Long shipmentItemId);

    List<ColdChainIncident> findByShipmentItemIdInOrderByCreatedAtDesc(List<Long> shipmentItemIds);

    List<ColdChainIncident> findByOrderIdOrderByCreatedAtDesc(Long orderId);
}

