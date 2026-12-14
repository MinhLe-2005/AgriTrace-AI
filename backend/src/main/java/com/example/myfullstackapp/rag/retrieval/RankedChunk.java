package com.example.myfullstackapp.rag.retrieval;

import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;

import java.util.UUID;

public record RankedChunk(
        UUID chunkId,
        UUID documentId,
        UUID versionId,
        String title,
        String headingPath,
        Integer pageNumber,
        String content,
        int tokenCount,
        KnowledgeSensitivity sensitivity,
        KnowledgeLanguage language,
        String embeddingProfileCode,
        Double vectorSimilarity,
        Double textScore,
        double rrfScore) {}
