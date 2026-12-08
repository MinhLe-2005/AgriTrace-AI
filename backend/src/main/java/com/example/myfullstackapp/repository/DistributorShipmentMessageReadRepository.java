package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.DistributorShipmentMessageRead;
import com.example.myfullstackapp.entity.DistributorShipmentMessageReadId;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface DistributorShipmentMessageReadRepository
        extends JpaRepository<DistributorShipmentMessageRead, DistributorShipmentMessageReadId> {

    @Query("""
            select receipt from DistributorShipmentMessageRead receipt
            where receipt.id.messageId in :messageIds
              and lower(receipt.id.recipientEmail) = lower(:recipientEmail)
            """)
    List<DistributorShipmentMessageRead> findForRecipientAndMessageIds(
            @Param("messageIds") Collection<UUID> messageIds,
            @Param("recipientEmail") String recipientEmail
    );
}
