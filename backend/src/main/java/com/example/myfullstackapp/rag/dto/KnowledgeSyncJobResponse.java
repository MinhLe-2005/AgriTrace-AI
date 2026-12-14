package com.example.myfullstackapp.rag.dto;

import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;

import java.time.Instant;
import java.util.UUID;

public record KnowledgeSyncJobResponse(
        UUID id,
        UUID documentId,
        UUID versionId,
        String jobType,
        KnowledgeSyncJobStatus status,
        int attempts,
        String errorDetail,
        Instant startedAt,
        Instant completedAt,
        Instant createdAt) {}
