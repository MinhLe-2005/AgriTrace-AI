package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.embedding.EmbeddingClient;
import com.example.myfullstackapp.rag.repository.KnowledgeEmbeddingProfileRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeRetrievalRepository;
import com.example.myfullstackapp.rag.retrieval.HybridRanker;
import com.example.myfullstackapp.rag.retrieval.KnowledgeRetrievalCache;
import com.example.myfullstackapp.rag.retrieval.RetrievalCandidate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class RagSecurityRoleMatrixTest {
    private final KnowledgeRetrievalRepository retrievalRepository = mock(KnowledgeRetrievalRepository.class);
    private final KnowledgeEmbeddingProfileRepository profileRepository = mock(KnowledgeEmbeddingProfileRepository.class);
    private final EmbeddingClient embeddingClient = mock(EmbeddingClient.class);
    private final KnowledgeAuditService auditService = mock(KnowledgeAuditService.class);
    private KnowledgeRetrievalService service;
    private final AtomicLong revision = new AtomicLong(1L);

    private final KnowledgeEmbeddingProfile gemini = KnowledgeEmbeddingProfile.builder()
            .code("gemini-embedding-001-1024")
            .provider("GEMINI")
            .model("gemini-embedding-001")
            .dimensions(1024)
            .externalProcessing(true)
            .active(true)
            .build();

    @BeforeEach
    void setUp() {
        KnowledgeRetrievalCache cache = new KnowledgeRetrievalCache.InMemory(Duration.ofMinutes(5), 100);
        service = new KnowledgeRetrievalService(
                retrievalRepository,
                profileRepository,
                List.of(embeddingClient),
                new HybridRanker(0.45, 2),
                cache,
                auditService);
        when(retrievalRepository.getCurrentRevision()).thenAnswer(inv -> revision.get());
        when(profileRepository.findByActiveTrueOrderByCreatedAtAsc()).thenReturn(List.of(gemini));
        when(embeddingClient.supports("GEMINI")).thenReturn(true);
        when(embeddingClient.embedQuery(any(), any())).thenReturn(new float[] {0.1f, 0.2f});
    }

    @Test
    void enforcesZeroCrossRoleLeakageAndCacheIsolationAcrossFullRoleMatrix() {
        RetrievalCandidate publicChunk = chunk("Public FAQ", KnowledgeSensitivity.PUBLIC);
        RetrievalCandidate warehouseChunk = chunk("Warehouse Internal SOP", KnowledgeSensitivity.INTERNAL);
        RetrievalCandidate restrictedAdminChunk = chunk("Restricted Admin Policy", KnowledgeSensitivity.RESTRICTED);

        when(retrievalRepository.searchByFullText(any(), any(), anyInt())).thenReturn(List.of());
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of()), anyInt()))
                .thenReturn(List.of(publicChunk));
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of(RoleName.CUSTOMER)), anyInt()))
                .thenReturn(List.of(publicChunk));
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of(RoleName.WAREHOUSE)), anyInt()))
                .thenReturn(List.of(publicChunk, warehouseChunk));
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of(RoleName.ADMIN)), anyInt()))
                .thenReturn(List.of(publicChunk, warehouseChunk, restrictedAdminChunk));

        // 1. Admin populates cache for the query
        var adminRes = service.search("quy trình kho", 5, "admin@agritrace.vn", Set.of(RoleName.ADMIN), true);
        assertEquals(KnowledgeSensitivity.RESTRICTED, adminRes.highestSensitivity());
        assertEquals(3, adminRes.chunks().size());

        // 2. Guest and Customer querying the exact same phrase must NEVER receive cached Admin/Warehouse chunks
        var guestRes = service.search("quy trình kho", 5, null, Set.of(), false);
        assertEquals(KnowledgeSensitivity.PUBLIC, guestRes.highestSensitivity());
        assertEquals(1, guestRes.chunks().size());
        assertTrue(guestRes.chunks().stream().allMatch(c -> c.sensitivity() == KnowledgeSensitivity.PUBLIC));

        var customerRes = service.search("quy trình kho", 5, "cust@agritrace.vn", Set.of(RoleName.CUSTOMER), false);
        assertEquals(KnowledgeSensitivity.PUBLIC, customerRes.highestSensitivity());
        assertEquals(1, customerRes.chunks().size());

        // 3. Warehouse receives PUBLIC + WAREHOUSE INTERNAL, never RESTRICTED Admin doc
        var whRes = service.search("quy trình kho", 5, "wh@agritrace.vn", Set.of(RoleName.WAREHOUSE), false);
        assertEquals(KnowledgeSensitivity.INTERNAL, whRes.highestSensitivity());
        assertEquals(2, whRes.chunks().size());
        assertFalse(whRes.chunks().stream().anyMatch(c -> c.sensitivity() == KnowledgeSensitivity.RESTRICTED));
    }

    @Test
    void archivedDocumentDisappearsImmediatelyWhenKnowledgeRevisionIncrements() {
        RetrievalCandidate liveChunk = chunk("Policy v1", KnowledgeSensitivity.PUBLIC);
        when(retrievalRepository.searchByFullText(any(), any(), anyInt())).thenReturn(List.of());
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of()), anyInt()))
                .thenReturn(List.of(liveChunk));

        var beforeArchive = service.search("policy", 5, null, Set.of(), false);
        assertTrue(beforeArchive.hasEvidence());

        // Simulate document archive: revision bumps and SQL no longer returns archived doc
        revision.incrementAndGet();
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of()), anyInt()))
                .thenReturn(List.of());

        var afterArchive = service.search("policy", 5, null, Set.of(), false);
        assertFalse(afterArchive.hasEvidence());
        assertEquals("NO_EVIDENCE", afterArchive.retrievalMode());
    }

    private static RetrievalCandidate chunk(String title, KnowledgeSensitivity sensitivity) {
        return new RetrievalCandidate(
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                title,
                "Section",
                1,
                title + " content",
                15,
                sensitivity,
                KnowledgeLanguage.VI,
                "gemini-embedding-001-1024",
                0.91,
                null);
    }
}
