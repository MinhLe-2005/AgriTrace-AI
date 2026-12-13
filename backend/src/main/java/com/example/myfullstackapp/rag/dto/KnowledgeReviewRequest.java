package com.example.myfullstackapp.rag.dto;

import jakarta.validation.constraints.Size;

public record KnowledgeReviewRequest(@Size(max = 1000) String note) {}
