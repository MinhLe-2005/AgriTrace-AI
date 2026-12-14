package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.DistributorShipmentMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface DistributorShipmentMessageRepository extends JpaRepository<DistributorShipmentMessage, UUID> {
    List<DistributorShipmentMessage> findByShipmentCodeIgnoreCaseOrderBySentAtAsc(String shipmentCode);

    Optional<DistributorShipmentMessage> findBySenderEmailAndClientMessageId(String senderEmail, UUID clientMessageId);

    boolean existsByShipmentCodeIgnoreCaseAndShipmentItemIdAndMessageTypeAndSentAtAfter(
            String shipmentCode,
            Long shipmentItemId,
            com.example.myfullstackapp.entity.DistributorShipmentMessageType messageType,
            Instant sentAfter
    );

    @Query("""
            select message from DistributorShipmentMessage message
            where lower(message.shipmentCode) in :shipmentCodes
            order by message.sentAt desc
            """)
    List<DistributorShipmentMessage> findNewestFirstByShipmentCodes(
            @Param("shipmentCodes") Collection<String> shipmentCodes
    );
}
