package com.example.myfullstackapp.exception;

/** Raised when a user exceeds the short chat-message burst limit. */
public class DistributorChatRateLimitException extends RuntimeException {
    private final long retryAfterSeconds;

    public DistributorChatRateLimitException(long retryAfterSeconds) {
        super("Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ít phút.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
