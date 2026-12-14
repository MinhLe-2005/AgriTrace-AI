package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.Shipment;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.UUID;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface ShipmentRepository extends JpaRepository<Shipment, Long> {
    Optional<Shipment> findByShipmentCodeIgnoreCase(String shipmentCode);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from Shipment s where upper(s.shipmentCode)=upper(:code)")
    Optional<Shipment> findByCodeForUpdate(@Param("code") String code);

    @Query("""
            select s.shipmentCode from Shipment s
            where lower(trim(s.lotCode))=lower(trim(:lotCode))
              and (s.destinationWarehouseId=:warehouseId
                   or (s.destinationWarehouseId is null and lower(trim(s.destination))=lower(trim(:warehouseName))))
              and s.status in ('IN_TRANSIT','DELIVERED')
              and (s.orderCodes is null or trim(s.orderCodes)='')
              and not exists (select d.id from WarehouseDocument d where d.handoverShipment.id=s.id
                  and d.type in (com.example.myfullstackapp.entity.WarehouseDocument.Type.TRANSFER,
                                 com.example.myfullstackapp.entity.WarehouseDocument.Type.OUTBOUND)
                  and d.status<>com.example.myfullstackapp.entity.WarehouseDocument.Status.CANCELLED)
            order by s.shipmentCode
            """)
    List<String> inboundCodes(@Param("lotCode") String lotCode, @Param("warehouseId") UUID warehouseId,
            @Param("warehouseName") String warehouseName);

    @Query("""
            select coalesce(sum(s.plannedQuantityKg - coalesce(s.receivedQuantityKg, 0)), 0)
            from Shipment s
            where s.plannedQuantityKg is not null and s.status <> 'CANCELLED'
              and lower(s.lotCode)=lower(:lotCode)
            """)
    BigDecimal outstandingPlannedKg(@Param("lotCode") String lotCode);
    List<Shipment> findAllByOrderByCreatedAtDesc();
    List<Shipment> findByStatusOrderByCreatedAtDesc(String status);
    List<Shipment> findByStatusAndEstimatedArrivalBeforeOrderByEstimatedArrivalAsc(String status, Instant estimatedArrival);
    List<Shipment> findByDistributorEmailIgnoreCaseOrderByCreatedAtDesc(String distributorEmail);
    List<Shipment> findByDistributorEmailIgnoreCaseAndStatusOrderByCreatedAtDesc(String distributorEmail, String status);
    List<Shipment> findByLotCodeIgnoreCaseOrderByCreatedAtAsc(String lotCode);

    @Query("""
            select shipment from Shipment shipment
            where shipment.distributorEmail is not null
              and trim(shipment.distributorEmail) <> ''
            order by shipment.createdAt desc
            """)
    List<Shipment> findAssignedShipmentsOrderByCreatedAtDesc();

    @Query("select s from Shipment s where lower(s.shipmentCode) in :shipmentCodes order by s.createdAt asc")
    List<Shipment> findByShipmentCodeIgnoreCaseIn(@Param("shipmentCodes") Collection<String> shipmentCodes);

    /** Legacy safeguard for shipment rows created before Order ownership fields existed. */
    @Query(value = """
            select exists (
                select 1 from agri_shipments s
                where concat(',', coalesce(s.order_codes, ''), ',') like concat('%,', :orderCode, ',%')
            )
            """, nativeQuery = true)
    boolean existsLegacyShipmentForOrderCode(@Param("orderCode") String orderCode);

    @Query(value = """
            select count(*) from agri_shipments s
            where coalesce(upper(s.status), '') <> 'CANCELLED'
              and concat(',', replace(coalesce(s.order_codes, ''), ' ', ''), ',') like concat('%,', :orderCode, ',%')
            """, nativeQuery = true)
    int countActiveShipmentsForOrderCode(@Param("orderCode") String orderCode);

    @Query(value = """
            select * from agri_shipments s
            where coalesce(upper(s.status), '') <> 'CANCELLED'
              and concat(',', replace(coalesce(s.order_codes, ''), ' ', ''), ',') like concat('%,', :orderCode, ',%')
            order by s.created_at asc, s.id asc
            """, nativeQuery = true)
    List<Shipment> findActiveShipmentsForOrderCode(@Param("orderCode") String orderCode);

    boolean existsByLotCodeIgnoreCaseAndStatusNot(String lotCode, String status);
}
