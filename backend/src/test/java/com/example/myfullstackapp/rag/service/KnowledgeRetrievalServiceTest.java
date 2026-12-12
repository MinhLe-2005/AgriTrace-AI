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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class KnowledgeRetrievalServiceTest {
    private final KnowledgeRetrievalRepository retrievalRepository = mock(KnowledgeRetrievalRepository.class);
    private final KnowledgeEmbeddingProfileRepository profileRepository = mock(KnowledgeEmbeddingProfileRepository.class);
    private final EmbeddingClient embeddingClient = mock(EmbeddingClient.class);
    private final KnowledgeAuditService auditService = mock(KnowledgeAuditService.class);
    private KnowledgeRetrievalCache cache;
    private KnowledgeRetrievalService service;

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
        cache = new KnowledgeRetrievalCache.InMemory(Duration.ofMinutes(5), 100);
        service = new KnowledgeRetrievalService(
                retrievalRepository,
                profileRepository,
                List.of(embeddingClient),
                new HybridRanker(0.45, 2),
                cache,
                auditService);
        when(retrievalRepository.getCurrentRevision()).thenReturn(1L);
        when(profileRepository.findByActiveTrueOrderByCreatedAtAsc()).thenReturn(List.of(gemini));
        when(embeddingClient.supports("GEMINI")).thenReturn(true);
    }

    @Test
    void runsHybridSearchCachesResultAndHidesDiagnosticsForNonAdmin() {
        RetrievalCandidate hit = new RetrievalCandidate(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "Kho lạnh", "FEFO", 1, "Nhiệt độ 4C - 8C", 12,
                KnowledgeSensitivity.INTERNAL, KnowledgeLanguage.VI,
                gemini.getCode(), 0.89, null);

        when(embeddingClient.embedQuery(gemini, "nhiệt độ kho lạnh")).thenReturn(new float[] {0.1f, 0.2f});
        when(retrievalRepository.searchByVector(eq(gemini.getCode()), any(), eq(Set.of(RoleName.WAREHOUSE)), anyInt()))
                .thenReturn(List.of(hit));
        when(retrievalRepository.searchByFullText(eq("nhiệt độ kho lạnh"), eq(Set.of(RoleName.WAREHOUSE)), anyInt()))
                .thenReturn(List.of());

        var first = service.search("nhiệt độ kho lạnh", 5, "wh@agritrace.vn", Set.of(RoleName.WAREHOUSE), false);
        assertTrue(first.hasEvidence());
        assertEquals("HYBRID", first.retrievalMode());
        assertEquals(KnowledgeSensitivity.INTERNAL, first.highestSensitivity());
        assertNull(first.diagnostics());
        assertNull(first.chunks().get(0).scoreDetails());

        // Second call hits cache and exposes diagnostics when requested for Admin
        var second = service.search("nhiệt độ kho lạnh", 5, "admin@agritrace.vn", Set.of(RoleName.WAREHOUSE), true);
        assertEquals("CACHE_HIT", second.retrievalMode());
        assertNotNull(second.diagnostics());
        assertTrue(second.diagnostics().cacheHit());
        assertNotNull(second.chunks().get(0).scoreDetails());
        verify(embeddingClient, times(1)).embedQuery(any(), any());
    }

    @Test
    void degradesGracefullyToKeywordOnlyWhenQueryEmbeddingFails() {
        RetrievalCandidate kwHit = new RetrievalCandidate(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "QR Guide", "GS1", 1, "Mã QR AGRITRACE-XL-2026-08", 10,
                KnowledgeSensitivity.PUBLIC, KnowledgeLanguage.VI,
                gemini.getCode(), null, 0.85);

        when(embeddingClient.embedQuery(any(), any())).thenThrow(new RuntimeException("Gemini down"));
        when(retrievalRepository.searchByFullText(eq("AGRITRACE-XL-2026-08"), eq(Set.of()), anyInt()))
                .thenReturn(List.of(kwHit));

        var response = service.search("AGRITRACE-XL-2026-08", 5, null, Set.of(), false);

        assertTrue(response.hasEvidence());
        assertEquals("KEYWORD_ONLY", response.retrievalMode());
        assertEquals(KnowledgeSensitivity.PUBLIC, response.highestSensitivity());
        assertEquals(1, response.chunks().size());
    }

    @Test
    void returnsNoEvidenceWhenNothingMatches() {
        when(embeddingClient.embedQuery(any(), any())).thenReturn(new float[] {0.1f, 0.2f});
        when(retrievalRepository.searchByVector(any(), any(), any(), anyInt())).thenReturn(List.of());
        when(retrievalRepository.searchByFullText(any(), any(), anyInt())).thenReturn(List.of());

        var response = service.search("không tồn tại trong kho", 5, null, Set.of(), false);

        assertFalse(response.hasEvidence());
        assertEquals("NO_EVIDENCE", response.retrievalMode());
        assertNull(response.highestSensitivity());
        assertEquals(0, response.chunks().size());
    }
}
