package com.example.myfullstackapp.rag.repository;

import com.example.myfullstackapp.rag.domain.KnowledgeSyncJob;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface KnowledgeSyncJobRepository extends JpaRepository<KnowledgeSyncJob, UUID> {
    List<KnowledgeSyncJob> findByDocumentIdOrderByCreatedAtDesc(UUID documentId);

    List<KnowledgeSyncJob> findTop20ByStatusOrderByCreatedAtAsc(KnowledgeSyncJobStatus status);

    boolean existsByVersionIdAndStatusIn(UUID versionId, List<KnowledgeSyncJobStatus> statuses);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select job from KnowledgeSyncJob job where job.id = :id")
    Optional<KnowledgeSyncJob> findByIdForUpdate(@Param("id") UUID id);
}
