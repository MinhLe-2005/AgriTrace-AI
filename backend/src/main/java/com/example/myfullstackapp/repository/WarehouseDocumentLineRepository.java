package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.WarehouseDocumentLine;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WarehouseDocumentLineRepository extends JpaRepository<WarehouseDocumentLine, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from WarehouseDocumentLine l join fetch l.document d where l.id = :id")
    Optional<WarehouseDocumentLine> findByIdForUpdate(@Param("id") UUID id);

    @Query("""
            select l from WarehouseDocumentLine l
            join fetch l.document d
            where l.shipmentItem.id in :shipmentItemIds
            order by d.createdAt asc, l.id asc
            """)
    List<WarehouseDocumentLine> findWithDocumentByShipmentItemIds(
            @Param("shipmentItemIds") Collection<Long> shipmentItemIds);

    boolean existsByLotId(String lotId);
}

