package com.example.myfullstackapp.rag.retrieval;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.Optional;

@Slf4j
@Component
@ConditionalOnProperty(name = "app.rag.cache.provider", havingValue = "redis")
public class RedisKnowledgeRetrievalCache implements KnowledgeRetrievalCache {
    private static final TypeReference<List<RankedChunk>> CHUNK_LIST = new TypeReference<>() {};

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final Duration ttl;

    public RedisKnowledgeRetrievalCache(
            StringRedisTemplate redis,
            ObjectMapper objectMapper,
            @Value("${app.rag.cache.ttl-seconds:300}") long ttlSeconds) {
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.ttl = Duration.ofSeconds(Math.max(5, ttlSeconds));
    }

    @Override
    public Optional<List<RankedChunk>> get(String key) {
        try {
            String json = redis.opsForValue().get(key);
            if (json == null || json.isBlank()) return Optional.empty();
            return Optional.of(List.copyOf(objectMapper.readValue(json, CHUNK_LIST)));
        } catch (Exception exception) {
            log.warn("Redis RAG cache read failed; continuing without cache: {}", exception.getMessage());
            return Optional.empty();
        }
    }

    @Override
    public void put(String key, List<RankedChunk> chunks) {
        try {
            redis.opsForValue().set(key, objectMapper.writeValueAsString(List.copyOf(chunks)), ttl);
        } catch (Exception exception) {
            log.warn("Redis RAG cache write failed; retrieval result remains usable: {}", exception.getMessage());
        }
    }
}
