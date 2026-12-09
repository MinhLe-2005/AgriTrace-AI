package com.example.myfullstackapp.dto.distributor;

/** Private STOMP error payload for a chat sender; it never exposes stack details. */
public record DistributorChatErrorResponse(
        String code,
        String message,
        Long retryAfterSeconds
) { }
