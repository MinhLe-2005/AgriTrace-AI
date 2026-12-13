package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.ShipmentItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ShipmentItemRepository extends JpaRepository<ShipmentItem, Long> {
    List<ShipmentItem> findByShipmentIdOrderByIdAsc(Long shipmentId);

    List<ShipmentItem> findByOrderItemIdOrderByCreatedAtAsc(Long orderItemId);

    Optional<ShipmentItem> findByShipmentIdAndQrCodeIgnoreCase(Long shipmentId, String qrCode);

    boolean existsByShipmentIdAndOrderItemId(Long shipmentId, Long orderItemId);
}
