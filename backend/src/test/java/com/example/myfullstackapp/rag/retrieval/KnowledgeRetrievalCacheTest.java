package com.example.myfullstackapp.rag.retrieval;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class KnowledgeRetrievalCacheTest {
    @Test
    void isolatesCacheKeysAcrossRolesAndInvalidatesOnRevisionChange() {
        KnowledgeRetrievalCache cache = new KnowledgeRetrievalCache.InMemory(Duration.ofMinutes(5), 100);
        String guestKey = KnowledgeRetrievalCache.buildKey(1L, Set.of(), List.of("p1"), 5, "chính sách kho");
        String farmerKey = KnowledgeRetrievalCache.buildKey(1L, Set.of(RoleName.FARMER), List.of("p1"), 5, "chính sách kho");
        String rev2FarmerKey = KnowledgeRetrievalCache.buildKey(2L, Set.of(RoleName.FARMER), List.of("p1"), 5, "chính sách kho");

        assertNotEquals(guestKey, farmerKey);
        assertNotEquals(farmerKey, rev2FarmerKey);

        RankedChunk chunk = new RankedChunk(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "SOP", "Sec", 1,
                "Internal farmer SOP", 10, KnowledgeSensitivity.INTERNAL, KnowledgeLanguage.VI,
                "p1", 0.9, 0.5, 0.03);
        cache.put(farmerKey, List.of(chunk));

        assertTrue(cache.get(farmerKey).isPresent());
        assertTrue(cache.get(guestKey).isEmpty());
        assertTrue(cache.get(rev2FarmerKey).isEmpty());
    }
}
