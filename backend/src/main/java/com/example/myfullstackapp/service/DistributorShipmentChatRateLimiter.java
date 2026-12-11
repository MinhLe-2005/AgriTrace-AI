package com.example.myfullstackapp.service;

import com.example.myfullstackapp.exception.DistributorChatRateLimitException;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Per-sender sliding-window guard for chat sends. The database idempotency key
 * protects retries; this guard protects genuinely new message spam.
 */
@Component
public class DistributorShipmentChatRateLimiter {
    static final int MAX_MESSAGES_PER_WINDOW = 12;
    static final Duration WINDOW = Duration.ofMinutes(1);
    private final ConcurrentHashMap<String, Deque<Instant>> sends = new ConcurrentHashMap<>();
    private final AtomicLong checks = new AtomicLong();

    public void check(String email) {
        String key = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        Instant now = Instant.now();
        if ((checks.incrementAndGet() & 255) == 0) evictExpiredBuckets(now);
        Deque<Instant> timestamps = sends.computeIfAbsent(key, ignored -> new ArrayDeque<>());
        synchronized (timestamps) {
            Instant cutoff = now.minus(WINDOW);
            while (!timestamps.isEmpty() && !timestamps.peekFirst().isAfter(cutoff)) timestamps.removeFirst();
            if (timestamps.size() >= MAX_MESSAGES_PER_WINDOW) {
                long retryAfter = Math.max(1, Duration.between(now, timestamps.peekFirst().plus(WINDOW)).toSeconds() + 1);
                throw new DistributorChatRateLimitException(retryAfter);
            }
            timestamps.addLast(now);
        }
    }

    private void evictExpiredBuckets(Instant now) {
        Instant cutoff = now.minus(WINDOW);
        sends.forEach((key, timestamps) -> {
            synchronized (timestamps) {
                while (!timestamps.isEmpty() && !timestamps.peekFirst().isAfter(cutoff)) timestamps.removeFirst();
                if (timestamps.isEmpty()) sends.remove(key, timestamps);
            }
        });
    }
}
