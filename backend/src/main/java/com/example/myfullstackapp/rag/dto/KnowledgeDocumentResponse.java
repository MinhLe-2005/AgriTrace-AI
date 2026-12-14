package com.example.myfullstackapp.rag.dto;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public record KnowledgeDocumentResponse(
        UUID id,
        String title,
        String description,
        KnowledgeSourceType sourceType,
        KnowledgeDocumentStatus status,
        KnowledgeSensitivity sensitivity,
        boolean allowExternalProcessing,
        KnowledgeLanguage language,
        UUID currentVersionId,
        Set<RoleName> allowedRoles,
        String createdBy,
        String reviewedBy,
        String reviewNote,
        Instant submittedAt,
        Instant reviewedAt,
        Instant publishedAt,
        Instant archivedAt,
        Instant createdAt,
        Instant updatedAt,
        List<KnowledgeVersionResponse> versions) {}
