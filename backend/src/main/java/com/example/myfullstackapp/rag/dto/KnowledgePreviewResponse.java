package com.example.myfullstackapp.rag.dto;

import java.util.List;
import java.util.UUID;

public record KnowledgePreviewResponse(
        UUID documentId,
        UUID versionId,
        int versionNumber,
        String originalFilename,
        String parserVersion,
        boolean ocrRequired,
        String extractedText,
        int totalChunks,
        List<ChunkPreview> chunks) {
    public record ChunkPreview(
            int sequenceNumber,
            String headingPath,
            Integer pageNumber,
            int tokenCount,
            String content) {}
}
