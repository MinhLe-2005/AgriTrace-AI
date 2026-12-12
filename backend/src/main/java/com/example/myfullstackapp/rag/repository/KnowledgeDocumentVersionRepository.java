package com.example.myfullstackapp.rag.repository;

import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface KnowledgeDocumentVersionRepository extends JpaRepository<KnowledgeDocumentVersion, UUID> {
    List<KnowledgeDocumentVersion> findByDocumentIdOrderByVersionNumberDesc(UUID documentId);

    List<KnowledgeDocumentVersion> findByDocumentIdInOrderByVersionNumberDesc(Collection<UUID> documentIds);

    Optional<KnowledgeDocumentVersion> findByIdAndDocumentId(UUID id, UUID documentId);

    int countByDocumentId(UUID documentId);
}
