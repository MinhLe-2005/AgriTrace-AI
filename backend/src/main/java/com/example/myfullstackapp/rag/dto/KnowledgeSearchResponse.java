package com.example.myfullstackapp.rag.dto;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;

import java.util.List;
import java.util.Set;
import java.util.UUID;

public record KnowledgeSearchResponse(
        boolean hasEvidence,
        String retrievalMode,
        KnowledgeSensitivity highestSensitivity,
        long latencyMs,
        List<RetrievedChunkItem> chunks,
        RetrievalDiagnostics diagnostics) {

    public record RetrievedChunkItem(
            UUID chunkId,
            UUID documentId,
            String title,
            String headingPath,
            Integer pageNumber,
            String content,
            KnowledgeSensitivity sensitivity,
            KnowledgeLanguage language,
            ScoreDetails scoreDetails) {}

    public record ScoreDetails(
            String embeddingProfileCode,
            Double vectorSimilarity,
            Double textScore,
            double rrfScore) {}

    public record RetrievalDiagnostics(
            long knowledgeRevision,
            boolean cacheHit,
            Set<RoleName> effectiveRoles,
            List<String> profilesQueried,
            int totalCandidates) {}
}
