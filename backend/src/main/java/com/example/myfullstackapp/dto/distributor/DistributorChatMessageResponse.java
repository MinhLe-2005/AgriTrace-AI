package com.example.myfullstackapp.dto.distributor;

import java.time.Instant;
import java.util.UUID;

public record DistributorChatMessageResponse(
        UUID id,
        String shipmentCode,
        String senderEmail,
        String senderName,
        String senderRole,
        String content,
        boolean readByMe,
        Instant sentAt,
        UUID clientMessageId,
        String orderCode,
        Long orderItemId,
        Long shipmentItemId,
        String lotCode,
        String messageType
) {
    public DistributorChatMessageResponse(UUID id, String shipmentCode, String senderEmail, String senderName,
                                          String senderRole, String content, boolean readByMe, Instant sentAt,
                                          UUID clientMessageId) {
        this(id, shipmentCode, senderEmail, senderName, senderRole, content, readByMe, sentAt,
                clientMessageId, null, null, null, null, "USER");
    }
}
