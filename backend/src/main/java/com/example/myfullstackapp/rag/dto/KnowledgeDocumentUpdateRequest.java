package com.example.myfullstackapp.rag.dto;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.Set;

public record KnowledgeDocumentUpdateRequest(
        @NotBlank @Size(max = 240) String title,
        @Size(max = 4000) String description,
        @NotNull KnowledgeLanguage language,
        @NotNull KnowledgeSensitivity sensitivity,
        Boolean allowExternalProcessing,
        Set<RoleName> allowedRoles) {}
