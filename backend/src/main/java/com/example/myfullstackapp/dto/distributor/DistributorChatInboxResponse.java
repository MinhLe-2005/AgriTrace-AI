package com.example.myfullstackapp.dto.distributor;

import java.time.Instant;

/** One shipment-scoped conversation visible in the Distributor/Admin inbox. */
public record DistributorChatInboxResponse(
        String shipmentCode,
        String orderCode,
        String status,
        String counterpartName,
        String route,
        String lastMessage,
        Instant lastMessageTime,
        long unreadCount
) { }
