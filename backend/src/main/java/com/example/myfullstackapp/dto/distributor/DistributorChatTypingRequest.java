package com.example.myfullstackapp.dto.distributor;

/** Transient STOMP command only; typing state is deliberately never persisted. */
public record DistributorChatTypingRequest(boolean isTyping) { }
