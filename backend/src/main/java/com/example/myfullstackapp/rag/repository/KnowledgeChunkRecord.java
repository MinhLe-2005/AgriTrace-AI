package com.example.myfullstackapp.rag.repository;

import java.util.UUID;

public record KnowledgeChunkRecord(
        UUID id,
        UUID versionId,
        int sequenceNumber,
        String headingPath,
        Integer pageNumber,
        String content,
        int tokenCount,
        String embeddingProfileCode,
        float[] embedding,
        String metadataJson) {}
