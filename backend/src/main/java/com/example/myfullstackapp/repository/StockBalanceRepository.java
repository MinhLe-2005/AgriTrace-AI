package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.StockBalance;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.InventoryLabel;

import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

public interface StockBalanceRepository extends JpaRepository<StockBalance, UUID> {
    @Query(
            """
            select b from StockBalance b
            where b.warehouseId=:warehouseId
              and (:lotId is null or b.lotId=:lotId)
              and (:locationId is null or b.locationId=:locationId)
              and (:onlyAvailable=false or
                   (b.held=false and b.quantityKg>0 and b.expiryDate>=:today
                    and exists (select l.id from StorageLocation l
                                left join l.zone z
                                where l.id=b.locationId and l.warehouse.id=:warehouseId
                                  and l.active=true and l.warehouse.active=true
                                  and (z is null or (z.active=true
                                       and upper(z.zoneType) not in ('QUARANTINE', 'RECEIVING'))))))
            """)
    Slice<StockBalance> searchWarehouse(
            @Param("warehouseId") UUID warehouseId,
            @Param("lotId") String lotId,
            @Param("locationId") UUID locationId,
            @Param("onlyAvailable") boolean onlyAvailable,
            @Param("today") LocalDate today,
            Pageable page);

    List<StockBalance> findByWarehouseIdOrderByExpiryDateAscLotIdAscLocationIdAsc(UUID warehouseId);

    List<StockBalance> findByWarehouseIdAndQuantityKgGreaterThanOrderByExpiryDateAscLotIdAscLocationIdAsc(
            UUID warehouseId, BigDecimal minQuantityKg);

    List<StockBalance> findByWarehouseIdInAndQuantityKgGreaterThanOrderByExpiryDateAscLotIdAscLocationIdAsc(
            Collection<UUID> warehouseIds, BigDecimal minQuantityKg);

    List<StockBalance> findByWarehouseIdAndIdIn(UUID warehouseId, Collection<UUID> ids);

    @Query("""
            select b from StockBalance b
            join StorageLocation l on l.id=b.locationId and l.warehouse.id=b.warehouseId
            left join l.zone z
            where b.warehouseId=:warehouseId
              and (:search='' or locate(lower(:search),lower(b.lotCode))>0
                   or locate(lower(:search),lower(b.productId))>0
                   or locate(lower(:search),lower(l.code))>0
                   or locate(lower(:search),lower(l.name))>0
                   or (z is not null and (locate(lower(:search),lower(z.code))>0
                        or locate(lower(:search),lower(z.name))>0))
                   or exists (select 1 from Product p
                              where concat('SKU:', p.id)=b.productId
                                and locate(lower(:search),lower(p.name))>0))
            """)
    Slice<StockBalance> searchStockTable(
            @Param("warehouseId") UUID warehouseId, @Param("search") String search, Pageable page);

    @Query("select distinct b.productId from StockBalance b where b.warehouseId=:warehouseId order by b.productId")
    List<String> productNames(@Param("warehouseId") UUID warehouseId);

    @Query("""
            select new com.example.myfullstackapp.dto.warehouse.WarehouseOperations$InventoryLabel(b.id,b.lotId,b.lotCode,b.productId) from StockBalance b
            where b.warehouseId=:warehouseId and b.id in :ids
            """)
    List<InventoryLabel> labelsForBalances(@Param("warehouseId") UUID warehouseId, @Param("ids") List<UUID> ids);

    @Query("""
            select distinct new com.example.myfullstackapp.dto.warehouse.WarehouseOperations$LotLabel(b.lotId,b.lotCode,b.productId) from StockBalance b
            where b.warehouseId=:warehouseId and b.lotId in :ids
            """)
    List<com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotLabel> labelsForLots(@Param("warehouseId") UUID warehouseId, @Param("ids") List<String> ids);

    List<StockBalance> findByLotCodeIgnoreCaseOrderByReceivedAtAsc(String lotCode);

    List<StockBalance> findByLotIdInOrderByExpiryDateAscReceivedAtAsc(Collection<String> lotIds);

    interface ProductWarehouse {
        String getProductId();
        UUID getWarehouseId();
    }

    @Query("select distinct b.productId as productId, b.warehouseId as warehouseId from StockBalance b where b.productId in :products")
    List<ProductWarehouse> warehousesForProducts(@Param("products") Collection<String> products);

    List<StockBalance> findByProductIdIn(Collection<String> productIds);

    List<StockBalance> findByQuantityKgGreaterThanOrderByExpiryDateAscReceivedAtAsc(BigDecimal minQty);

    Optional<StockBalance> findByWarehouseIdAndLocationIdAndLotId(
            UUID warehouseId, UUID locationId, String lotId);

    Optional<StockBalance> findByIdAndWarehouseId(UUID id, UUID warehouseId);

    @Query("select coalesce(sum(b.quantityKg),0) from StockBalance b where b.locationId=:id")
    BigDecimal sumQuantityByLocation(@Param("id") UUID locationId);

    @Query("select coalesce(sum(b.quantityKg),0) from StockBalance b where b.warehouseId=:id")
    BigDecimal sumQuantityByWarehouse(@Param("id") UUID warehouseId);

    @Query(
            "select coalesce(sum(b.quantityKg),0) from StockBalance b"
                    + " join StorageLocation l on l.id=b.locationId"
                    + " where b.warehouseId=:warehouseId and l.zone.id=:zoneId")
    BigDecimal sumQuantityByZone(
            @Param("warehouseId") UUID warehouseId, @Param("zoneId") UUID zoneId);

    interface WarehouseStockSum {
        UUID getWarehouseId();
        BigDecimal getTotalKg();
    }

    @Query(
            "select b.warehouseId as warehouseId, coalesce(sum(b.quantityKg), 0) as totalKg"
                    + " from StockBalance b"
                    + " where b.warehouseId in :ids"
                    + " group by b.warehouseId")
    List<WarehouseStockSum> sumQuantityByWarehouseIds(@Param("ids") Collection<UUID> warehouseIds);
}
