package com.example.myfullstackapp.service;

import com.example.myfullstackapp.exception.DistributorChatRateLimitException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class DistributorShipmentChatRateLimiterTest {
    @Test
    void limitsNewMessagesPerSenderWithinOneMinute() {
        DistributorShipmentChatRateLimiter limiter = new DistributorShipmentChatRateLimiter();

        for (int index = 0; index < DistributorShipmentChatRateLimiter.MAX_MESSAGES_PER_WINDOW; index++) {
            assertDoesNotThrow(() -> limiter.check("driver@example.com"));
        }

        assertThrows(DistributorChatRateLimitException.class, () -> limiter.check("driver@example.com"));
    }
}
