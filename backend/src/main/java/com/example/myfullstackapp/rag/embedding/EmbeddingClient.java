package com.example.myfullstackapp.rag.embedding;

import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;

import java.util.List;

public interface EmbeddingClient {
    boolean supports(String provider);

    List<float[]> embedDocuments(KnowledgeEmbeddingProfile profile, List<String> texts);

    float[] embedQuery(KnowledgeEmbeddingProfile profile, String query);
}
