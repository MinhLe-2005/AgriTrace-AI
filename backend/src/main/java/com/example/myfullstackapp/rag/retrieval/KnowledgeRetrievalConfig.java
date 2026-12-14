package com.example.myfullstackapp.rag.retrieval;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;

import java.time.Duration;

@Configuration
public class KnowledgeRetrievalConfig {
    @Bean
    @ConditionalOnMissingBean(KnowledgeRetrievalCache.class)
    KnowledgeRetrievalCache knowledgeRetrievalCache(
            @Value("${app.rag.cache.ttl-seconds:300}") long ttlSeconds,
            @Value("${app.rag.cache.max-entries:500}") int maxEntries) {
        return new KnowledgeRetrievalCache.InMemory(Duration.ofSeconds(Math.max(5, ttlSeconds)), maxEntries);
    }
}
