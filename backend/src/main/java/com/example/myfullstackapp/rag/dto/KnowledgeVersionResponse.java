package com.example.myfullstackapp.rag.dto;

import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;

import java.time.Instant;
import java.util.UUID;

public record KnowledgeVersionResponse(
        UUID id,
        int versionNumber,
        String originalFilename,
        String mimeType,
        long byteSize,
        String sha256,
        KnowledgeIndexingStatus indexingStatus,
        String indexingError,
        KnowledgeVersionReviewStatus reviewStatus,
        String reviewedBy,
        String reviewNote,
        Instant reviewedAt,
        String createdBy,
        Instant createdAt) {}
