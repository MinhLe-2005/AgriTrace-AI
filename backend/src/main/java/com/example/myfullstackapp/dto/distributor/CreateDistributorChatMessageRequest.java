package com.example.myfullstackapp.dto.distributor;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record CreateDistributorChatMessageRequest(
        @NotBlank(message = "Nội dung tin nhắn không được để trống")
        @Size(max = 2000, message = "Tin nhắn tối đa 2000 ký tự") String content,
        UUID clientMessageId,
        Long orderItemId,
        Long shipmentItemId,
        @Size(max = 64) String lotCode
) {
    public CreateDistributorChatMessageRequest(String content, UUID clientMessageId) {
        this(content, clientMessageId, null, null, null);
    }
}
