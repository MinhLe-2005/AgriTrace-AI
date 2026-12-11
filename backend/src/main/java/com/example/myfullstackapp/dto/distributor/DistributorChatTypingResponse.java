package com.example.myfullstackapp.dto.distributor;

/** Private, ephemeral typing signal for one shipment chat. */
public record DistributorChatTypingResponse(
        String shipmentCode,
        String senderEmail,
        String senderName,
        String senderRole,
        boolean isTyping
) { }
