package com.example.myfullstackapp.rag.repository;

import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface KnowledgeDocumentRepository extends JpaRepository<KnowledgeDocument, UUID> {
    @Override
    @EntityGraph(attributePaths = "allowedRoles")
    Optional<KnowledgeDocument> findById(UUID id);

    @EntityGraph(attributePaths = "allowedRoles")
    List<KnowledgeDocument> findAllByOrderByUpdatedAtDesc();

    @EntityGraph(attributePaths = "allowedRoles")
    List<KnowledgeDocument> findByStatusOrderByUpdatedAtDesc(KnowledgeDocumentStatus status);

    @EntityGraph(attributePaths = "allowedRoles")
    Optional<KnowledgeDocument> findBySourceTypeAndTitleIgnoreCase(KnowledgeSourceType sourceType, String title);

    @Modifying
    @Query(
            value = "UPDATE rag.knowledge_revisions SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = 1",
            nativeQuery = true)
    int incrementRevision();
}
