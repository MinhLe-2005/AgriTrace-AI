package com.example.myfullstackapp.rag.retrieval;

import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RedisKnowledgeRetrievalCacheTest {
    @Test
    void roundTripsRankedChunksAndUsesConfiguredTtl() throws Exception {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
        RankedChunk chunk = new RankedChunk(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "Guide", "Intro", 1,
                "Cold-chain guide", 12, KnowledgeSensitivity.PUBLIC, KnowledgeLanguage.EN,
                "gemini-embedding-001-1024", 0.9, 0.5, 0.03);
        when(redis.opsForValue()).thenReturn(values);
        when(values.get("key")).thenReturn(mapper.writeValueAsString(List.of(chunk)));
        RedisKnowledgeRetrievalCache cache = new RedisKnowledgeRetrievalCache(redis, mapper, 120);

        assertEquals(List.of(chunk), cache.get("key").orElseThrow());
        cache.put("key", List.of(chunk));

        verify(values).set(eq("key"), any(String.class), eq(Duration.ofSeconds(120)));
    }

    @Test
    void redisFailureDegradesToCacheMiss() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        when(values.get("key")).thenThrow(new IllegalStateException("Redis down"));
        RedisKnowledgeRetrievalCache cache = new RedisKnowledgeRetrievalCache(redis, new ObjectMapper(), 60);

        assertTrue(cache.get("key").isEmpty());
    }
}
