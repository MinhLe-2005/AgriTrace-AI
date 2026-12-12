package com.example.myfullstackapp.rag.retrieval;

import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HybridRankerTest {
    private final HybridRanker ranker = new HybridRanker(0.50, 2);

    @Test
    void fusesVectorAndFullTextWithRrfAndDropsBelowThreshold() {
        UUID docA = UUID.randomUUID();
        UUID docB = UUID.randomUUID();
        UUID chunkBoth = UUID.randomUUID();
        UUID chunkVecOnly = UUID.randomUUID();
        UUID chunkLowSim = UUID.randomUUID();

        List<RetrievalCandidate> vectorList = List.of(
                candidate(chunkVecOnly, docA, "Vector only high", 0.88, null),
                candidate(chunkBoth, docB, "Appears in both vector and keyword", 0.82, null),
                candidate(chunkLowSim, docB, "Too weak vector match", 0.30, null));
        List<RetrievalCandidate> fullTextList = List.of(
                candidate(chunkBoth, docB, "Appears in both vector and keyword", null, 0.95));

        List<RankedChunk> ranked = ranker.rank(List.of(vectorList), fullTextList, 5);

        assertEquals(2, ranked.size());
        assertEquals(chunkBoth, ranked.get(0).chunkId());
        assertEquals(chunkVecOnly, ranked.get(1).chunkId());
        assertTrue(ranked.get(0).rrfScore() > ranked.get(1).rrfScore());
    }

    @Test
    void deduplicatesNormalizedContentAndCapsChunksPerDocument() {
        UUID docA = UUID.randomUUID();
        UUID docB = UUID.randomUUID();
        List<RetrievalCandidate> vectorList = List.of(
                candidate(UUID.randomUUID(), docA, "Kho lạnh 4C - 8C", 0.95, null),
                candidate(UUID.randomUUID(), docA, "  kho   lạnh 4c - 8c ", 0.94, null),
                candidate(UUID.randomUUID(), docA, "Quy trình FEFO 1", 0.90, null),
                candidate(UUID.randomUUID(), docA, "Quy trình FEFO 2 vượt giới hạn doc", 0.89, null),
                candidate(UUID.randomUUID(), docB, "Tài liệu khác từ doc B", 0.85, null));

        List<RankedChunk> ranked = ranker.rank(List.of(vectorList), List.of(), 5);

        assertEquals(3, ranked.size());
        long fromDocA = ranked.stream().filter(c -> c.documentId().equals(docA)).count();
        long fromDocB = ranked.stream().filter(c -> c.documentId().equals(docB)).count();
        assertEquals(2, fromDocA);
        assertEquals(1, fromDocB);
    }

    private static RetrievalCandidate candidate(
            UUID chunkId, UUID docId, String content, Double vectorSim, Double textScore) {
        return new RetrievalCandidate(
                chunkId, docId, UUID.randomUUID(), "Title", "Heading", 1,
                content, 20, KnowledgeSensitivity.PUBLIC, KnowledgeLanguage.VI,
                "gemini-embedding-001-1024", vectorSim, textScore);
    }
}
