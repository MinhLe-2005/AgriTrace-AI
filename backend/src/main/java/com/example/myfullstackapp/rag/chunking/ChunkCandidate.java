package com.example.myfullstackapp.rag.chunking;

public record ChunkCandidate(
        int sequenceNumber,
        String headingPath,
        Integer pageNumber,
        String content,
        int tokenCount) {}
