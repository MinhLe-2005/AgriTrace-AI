package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.LotDefectMessage;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LotDefectMessageRepository extends JpaRepository<LotDefectMessage, UUID> {
    List<LotDefectMessage> findByLotCodeIgnoreCaseOrderByCreatedAtAsc(String lotCode);

    long countByLotCodeIgnoreCase(String lotCode);
}
