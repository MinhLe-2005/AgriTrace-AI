package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.WarehouseDocument;

import jakarta.persistence.LockModeType;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.util.*;

public interface WarehouseDocumentRepository extends JpaRepository<WarehouseDocument, UUID> {
    @Query(
            "select d from WarehouseDocument d left join fetch d.handoverShipment where"
                    + " d.warehouseId=:warehouseId and d.type=:type order by d.createdAt desc")
    List<WarehouseDocument> findByWarehouseIdAndTypeOrderByCreatedAtDesc(
            UUID warehouseId, WarehouseDocument.Type type, Pageable page);

    interface LockScope {
        UUID getId();

        UUID getWarehouseId();

        UUID getTargetWarehouseId();

        WarehouseDocument.Type getType();
    }

    @Query(
            "select d.id as id, d.warehouseId as warehouseId, d.targetWarehouseId as"
                + " targetWarehouseId, d.type as type from WarehouseDocument d where d.id=:id and"
                + " (d.warehouseId=:warehouseId or d.targetWarehouseId=:warehouseId)")
    Optional<LockScope> findLockScopeByIdAndWarehouseId(
            @Param("id") UUID id, @Param("warehouseId") UUID warehouseId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query(
            "select d from WarehouseDocument d where d.id=:id and (d.warehouseId=:warehouseId or"
                + " d.targetWarehouseId=:warehouseId)")
    Optional<WarehouseDocument> findScopedForUpdate(
            @Param("id") UUID id, @Param("warehouseId") UUID warehouseId);

    Optional<WarehouseDocument> findByIdAndWarehouseId(UUID id, UUID warehouseId);

    List<WarehouseDocument> findByReservationIdAndStatus(
            UUID reservationId, WarehouseDocument.Status status);

    List<WarehouseDocument> findByReservationIdAndTypeAndHandoverShipmentIsNull(
            UUID reservationId, WarehouseDocument.Type type);

    List<WarehouseDocument> findByHandoverShipmentId(Long shipmentId);

    Optional<WarehouseDocument> findFirstByHandoverShipmentIdAndTypeAndStatusNot(
            Long shipmentId, WarehouseDocument.Type type, WarehouseDocument.Status status);

    boolean existsByHandoverShipmentIdAndTypeAndStatusNot(
            Long shipmentId, WarehouseDocument.Type type, WarehouseDocument.Status status);

    interface LogisticsDiscrepancy {
        String getReference();

        String getKind();
    }

    @Query(
            value =
                    """
            select 'TRANSFER_NO_SHIPMENT' as kind, cast(d.id as text) as reference
            from wh_documents d
            where d.warehouse_id=:warehouseId and d.type='TRANSFER' and d.status='IN_TRANSIT'
              and d.handover_shipment_id is null
            union all
            select 'TRANSFER_OVERDUE', cast(d.id as text)
            from wh_documents d
            where d.target_warehouse_id=:warehouseId and d.type='TRANSFER' and d.status='IN_TRANSIT'
              and d.confirmed_at<:cutoff
            union all
            select 'SHIPMENT_NO_HANDOVER', s.shipment_code
            from agri_shipments s
            where s.status in ('IN_TRANSIT','DELIVERED','RECEIVED')
              and (s.origin_warehouse_id=:warehouseId or s.origin_warehouse_id is null)
              and exists (
                  select 1 from agri_orders o join wh_reservations r on r.order_id=o.id
                  where r.warehouse_id=:warehouseId
                    and r.status in ('ACTIVE', 'CONSUMED')
                    and (o.shipment_code=s.shipment_code
                         or (s.order_codes is not null
                             and o.order_code = any(string_to_array(replace(s.order_codes, ' ', ''), ','))))
                    and not exists (
                        select 1 from wh_reservations related join wh_documents d on d.reservation_id=related.id
                        where related.order_id=o.id and d.warehouse_id=r.warehouse_id
                          and d.type='OUTBOUND' and d.status='HANDED_OVER' and d.handover_shipment_id=s.id
                    )
              )
            union all
            select 'INBOUND_RECEIPT_OVERDUE', s.shipment_code
            from agri_shipments s
            where s.destination_warehouse_id=:warehouseId and s.status='DELIVERED'
              and s.planned_quantity_kg>s.received_quantity_kg and s.actual_arrival<:cutoff
            union all
            select 'WAREHOUSE_DESTINATION_MISMATCH', s.shipment_code
            from wh_documents d
            join agri_shipments s on s.id=d.handover_shipment_id
            join warehouses w on w.id=case when d.type='INBOUND' then d.warehouse_id else d.target_warehouse_id end
            where d.type in ('INBOUND','TRANSFER') and d.status in ('CONFIRMED','IN_TRANSIT','RECEIVED')
              and w.id=:warehouseId
              and (s.destination_warehouse_id<>w.id
                   or (s.destination_warehouse_id is null and lower(trim(s.destination))<>lower(trim(w.name))))
            """,
            nativeQuery = true)
    List<LogisticsDiscrepancy> logisticsDiscrepancies(
            @Param("warehouseId") UUID warehouseId, @Param("cutoff") java.time.Instant cutoff);

    @Query(
            "select d from WarehouseDocument d left join fetch d.handoverShipment where d.id=:id and (d.warehouseId=:warehouseId or"
                + " (d.targetWarehouseId=:warehouseId and d.type=:type))")
    Optional<WarehouseDocument> findVisible(
            @Param("id") UUID id,
            @Param("warehouseId") UUID warehouseId,
            @Param("type") WarehouseDocument.Type type);

    @Query(
            "select d from WarehouseDocument d left join fetch d.handoverShipment where d.warehouseId=:warehouseId or"
                + " (d.targetWarehouseId=:warehouseId and d.type=:type) order by d.createdAt desc,"
                + " d.id desc")
    List<WarehouseDocument> findVisibleDocuments(
            @Param("warehouseId") UUID warehouseId,
            @Param("type") WarehouseDocument.Type type,
            Pageable page);

    List<WarehouseDocument> findByWarehouseIdOrderByCreatedAtDesc(UUID warehouseId, Pageable page);

    long countByWarehouseIdAndStatus(UUID warehouseId, WarehouseDocument.Status status);

    long countByTargetWarehouseIdAndTypeAndStatus(
            UUID targetWarehouseId, WarehouseDocument.Type type, WarehouseDocument.Status status);

    long countByWarehouseIdAndStatusAndCreatedAtBefore(
            UUID warehouseId, WarehouseDocument.Status status, java.time.Instant cutoff);

    @Query(
            "select d.warehouseId, count(d) from WarehouseDocument d where d.warehouseId in"
                    + " :warehouseIds and d.status = :status group by d.warehouseId")
    List<Object[]> countByWarehouseIdInAndStatusGrouped(
            @Param("warehouseIds") Collection<UUID> warehouseIds,
            @Param("status") WarehouseDocument.Status status);

    @Query(
            "select d.targetWarehouseId, count(d) from WarehouseDocument d where"
                    + " d.targetWarehouseId in :warehouseIds and d.type = :type and d.status ="
                    + " :status group by d.targetWarehouseId")
    List<Object[]> countByTargetWarehouseIdInAndTypeAndStatusGrouped(
            @Param("warehouseIds") Collection<UUID> warehouseIds,
            @Param("type") WarehouseDocument.Type type,
            @Param("status") WarehouseDocument.Status status);

    @Query(
            "select coalesce(sum(l.damagedKg), 0) from WarehouseDocumentLine l join l.document d"
                    + " where l.lotId = :lotId and d.type = 'INBOUND' and d.status = 'CONFIRMED'")
    BigDecimal totalConfirmedDamagedKg(@Param("lotId") String lotId);
}
