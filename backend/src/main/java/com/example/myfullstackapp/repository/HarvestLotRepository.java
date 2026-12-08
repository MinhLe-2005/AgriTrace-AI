package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.HarvestLot;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface HarvestLotRepository extends JpaRepository<HarvestLot, Long> {

    List<HarvestLot> findAllByOrderByCreatedAtDesc();

    List<HarvestLot> findByOwnerIdIgnoreCaseOrderByCreatedAtDesc(String ownerId);

    List<HarvestLot> findByFarmCodeIgnoreCaseOrderByCreatedAtDesc(String farmCode);

    Optional<HarvestLot> findByCodeIgnoreCase(String code);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from HarvestLot l where l.id in :ids order by l.id")
    List<HarvestLot> lockByIds(@Param("ids") List<Long> ids);

    boolean existsByCodeIgnoreCase(String code);

    List<HarvestLot> findByStatusIgnoreCase(String status);

    void deleteByCodeIgnoreCase(String code);
}
