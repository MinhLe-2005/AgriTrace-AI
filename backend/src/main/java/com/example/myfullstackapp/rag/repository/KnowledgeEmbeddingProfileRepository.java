package com.example.myfullstackapp.rag.repository;

import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface KnowledgeEmbeddingProfileRepository extends JpaRepository<KnowledgeEmbeddingProfile, String> {
    List<KnowledgeEmbeddingProfile> findByActiveTrueOrderByCreatedAtAsc();

    Optional<KnowledgeEmbeddingProfile> findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(
            boolean externalProcessing);
}
