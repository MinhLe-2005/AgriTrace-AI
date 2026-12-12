package com.example.myfullstackapp.rag.retrieval;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Component
public class HybridRanker {
    private static final double RRF_K = 60.0;

    private final double minVectorSimilarity;
    private final int maxChunksPerDocument;

    public HybridRanker() {
        this(0.45, 2);
    }

    public HybridRanker(
            @Value("${app.rag.retrieval.min-vector-similarity:0.45}") double minVectorSimilarity,
            @Value("${app.rag.retrieval.max-chunks-per-document:2}") int maxChunksPerDocument) {
        this.minVectorSimilarity = minVectorSimilarity;
        this.maxChunksPerDocument = Math.max(1, maxChunksPerDocument);
    }

    public List<RankedChunk> rank(
            List<List<RetrievalCandidate>> vectorRankLists,
            List<RetrievalCandidate> fullTextList,
            int topK) {
        int limit = Math.max(1, Math.min(10, topK));

        Map<UUID, MutableScore> merged = new LinkedHashMap<>();

        if (vectorRankLists != null) {
            for (List<RetrievalCandidate> list : vectorRankLists) {
                if (list == null) continue;
                int rank = 0;
                for (RetrievalCandidate candidate : list) {
                    if (candidate.vectorSimilarity() != null
                            && candidate.vectorSimilarity() < minVectorSimilarity) {
                        continue;
                    }
                    rank++;
                    MutableScore acc = merged.computeIfAbsent(
                            candidate.chunkId(), id -> new MutableScore(candidate));
                    acc.rrfScore += 1.0 / (RRF_K + rank);
                    acc.updateVectorSimilarity(candidate.vectorSimilarity());
                }
            }
        }

        if (fullTextList != null) {
            int rank = 0;
            for (RetrievalCandidate candidate : fullTextList) {
                if (candidate.textScore() != null && candidate.textScore() <= 0.0) {
                    continue;
                }
                rank++;
                MutableScore acc = merged.computeIfAbsent(
                        candidate.chunkId(), id -> new MutableScore(candidate));
                acc.rrfScore += 1.0 / (RRF_K + rank);
                acc.updateTextScore(candidate.textScore());
            }
        }

        List<RankedChunk> sorted = merged.values().stream()
                .map(MutableScore::toRanked)
                .sorted(Comparator
                        .comparingDouble(RankedChunk::rrfScore).reversed()
                        .thenComparing(c -> c.vectorSimilarity() == null ? -1.0 : c.vectorSimilarity(), Comparator.reverseOrder())
                        .thenComparing(c -> c.textScore() == null ? -1.0 : c.textScore(), Comparator.reverseOrder()))
                .toList();

        List<RankedChunk> selected = new ArrayList<>(limit);
        Set<String> seenContent = new HashSet<>();
        Map<UUID, Integer> perDocumentCount = new HashMap<>();

        for (RankedChunk chunk : sorted) {
            if (selected.size() >= limit) break;
            String normalizedContent = normalizeContent(chunk.content());
            if (!seenContent.add(normalizedContent)) {
                continue;
            }
            int docCount = perDocumentCount.getOrDefault(chunk.documentId(), 0);
            if (docCount >= maxChunksPerDocument) {
                continue;
            }
            perDocumentCount.put(chunk.documentId(), docCount + 1);
            selected.add(chunk);
        }

        return selected;
    }

    private static String normalizeContent(String content) {
        if (content == null) return "";
        return content.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    private static final class MutableScore {
        private final RetrievalCandidate base;
        private Double bestVectorSimilarity;
        private Double bestTextScore;
        private double rrfScore;

        private MutableScore(RetrievalCandidate base) {
            this.base = base;
            this.bestVectorSimilarity = base.vectorSimilarity();
            this.bestTextScore = base.textScore();
        }

        private void updateVectorSimilarity(Double sim) {
            if (sim == null) return;
            if (bestVectorSimilarity == null || sim > bestVectorSimilarity) {
                bestVectorSimilarity = sim;
            }
        }

        private void updateTextScore(Double score) {
            if (score == null) return;
            if (bestTextScore == null || score > bestTextScore) {
                bestTextScore = score;
            }
        }

        private RankedChunk toRanked() {
            return new RankedChunk(
                    base.chunkId(),
                    base.documentId(),
                    base.versionId(),
                    base.title(),
                    base.headingPath(),
                    base.pageNumber(),
                    base.content(),
                    base.tokenCount(),
                    base.sensitivity(),
                    base.language(),
                    base.embeddingProfileCode(),
                    bestVectorSimilarity,
                    bestTextScore,
                    rrfScore);
        }
    }
}
