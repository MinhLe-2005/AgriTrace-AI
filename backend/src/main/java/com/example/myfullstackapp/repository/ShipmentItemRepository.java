package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.ShipmentItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

public interface ShipmentItemRepository extends JpaRepository<ShipmentItem, Long> {
    List<ShipmentItem> findByShipmentIdOrderByIdAsc(Long shipmentId);

    List<ShipmentItem> findByOrderItemIdOrderByCreatedAtAsc(Long orderItemId);

    Optional<ShipmentItem> findByShipmentIdAndQrCodeIgnoreCase(Long shipmentId, String qrCode);

    Optional<ShipmentItem> findByIdAndShipmentId(Long id, Long shipmentId);

    boolean existsByShipmentIdAndOrderItemId(Long shipmentId, Long orderItemId);

    @Query("""
            select coalesce(sum(si.plannedQuantity), 0)
            from ShipmentItem si
            join si.shipment s
            where si.orderItem.id = :orderItemId
              and upper(s.status) <> 'CANCELLED'
            """)
    BigDecimal sumActivePlannedQuantityByOrderItemId(@Param("orderItemId") Long orderItemId);

    @Query("""
            select coalesce(sum(si.plannedQuantity), 0)
            from ShipmentItem si
            join si.shipment s
            where si.orderItem.id = :orderItemId
              and upper(coalesce(si.lotCode, '')) = upper(:lotCode)
              and upper(s.status) <> 'CANCELLED'
            """)
    BigDecimal sumActivePlannedQuantityByOrderItemIdAndLotCode(
            @Param("orderItemId") Long orderItemId,
            @Param("lotCode") String lotCode);
    @Query("""
            select si from ShipmentItem si
            join fetch si.shipment s
            join fetch si.orderItem oi
            where oi.order.id = :orderId
            order by si.id asc
            """)
    List<ShipmentItem> findWithShipmentAndOrderItemByOrderId(@Param("orderId") Long orderId);

    @Query("""
            select count(si) > 0 from ShipmentItem si
            join si.shipment s
            join si.orderItem oi
            where oi.order.id = :orderId
              and lower(s.distributorEmail) = lower(:actorEmail)
            """)
    boolean existsByOrderIdAndDistributorEmail(
            @Param("orderId") Long orderId,
            @Param("actorEmail") String actorEmail);

    @Query("""
            select count(si) > 0 from ShipmentItem si
            join si.shipment s
            where si.id = :shipmentItemId
              and lower(s.distributorEmail) = lower(:actorEmail)
            """)
    boolean existsByIdAndDistributorEmail(
            @Param("shipmentItemId") Long shipmentItemId,
            @Param("actorEmail") String actorEmail);

    @Query("""
            select si from ShipmentItem si
            join fetch si.shipment s
            join fetch si.orderItem oi
            join fetch oi.order o
            left join fetch si.sourceWarehouse w
            where (:isAdmin = true or lower(s.distributorEmail) = lower(:actorEmail))
              and upper(s.status) <> 'CANCELLED'
            order by si.createdAt desc
            """)
    List<ShipmentItem> findVisibleForDistributorProducts(
            @Param("actorEmail") String actorEmail,
            @Param("isAdmin") boolean isAdmin);
}
