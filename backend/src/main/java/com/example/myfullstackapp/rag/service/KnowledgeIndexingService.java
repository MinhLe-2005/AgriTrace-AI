package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJob;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncJobResponse;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeSyncJobRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;

@Slf4j
@Service
public class KnowledgeIndexingService {
    public static final String JOB_TYPE_INDEX_VERSION = "INDEX_VERSION";
    public static final String JOB_TYPE_SYNC_REPOSITORY = "SYNC_REPOSITORY";
    public static final String JOB_TYPE_SYNC_SYSTEM = "SYNC_SYSTEM";
    private static final List<KnowledgeSyncJobStatus> ACTIVE_JOB_STATUSES =
            List.of(KnowledgeSyncJobStatus.PENDING, KnowledgeSyncJobStatus.RUNNING);

    private final KnowledgeDocumentRepository documents;
    private final KnowledgeDocumentVersionRepository versions;
    private final KnowledgeSyncJobRepository jobs;
    private final KnowledgeIndexingWorker worker;
    private final Executor indexingExecutor;
    private final Set<UUID> locallyScheduledJobs = ConcurrentHashMap.newKeySet();

    public KnowledgeIndexingService(
            KnowledgeDocumentRepository documents,
            KnowledgeDocumentVersionRepository versions,
            KnowledgeSyncJobRepository jobs,
            KnowledgeIndexingWorker worker,
            @Qualifier("ragIndexingExecutor") Executor indexingExecutor) {
        this.documents = documents;
        this.versions = versions;
        this.jobs = jobs;
        this.worker = worker;
        this.indexingExecutor = indexingExecutor;
    }

    @Transactional
    public KnowledgeSyncJobResponse enqueueIndexing(UUID documentId, UUID requestedVersionId, String jobType) {
        KnowledgeDocument document = documents.findById(documentId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài liệu tri thức"));
        if (document.getStatus() != KnowledgeDocumentStatus.APPROVED
                && document.getStatus() != KnowledgeDocumentStatus.PUBLISHED) {
            throw new ConflictException("Chỉ tài liệu đã phê duyệt hoặc đang xuất bản mới có thể lập chỉ mục");
        }
        KnowledgeDocumentVersion targetVersion = resolveTargetVersion(document, requestedVersionId);
        if (targetVersion.getReviewStatus() != KnowledgeVersionReviewStatus.APPROVED) {
            throw new ConflictException("Phiên bản tài liệu phải được phê duyệt trước khi lập chỉ mục");
        }
        if (jobs.existsByVersionIdAndStatusIn(targetVersion.getId(), ACTIVE_JOB_STATUSES)) {
            throw new ConflictException("Phiên bản tài liệu này đã có tác vụ lập chỉ mục đang chờ hoặc đang chạy");
        }

        targetVersion.setIndexingStatus(KnowledgeIndexingStatus.PENDING);
        targetVersion.setIndexingError(null);
        versions.saveAndFlush(targetVersion);

        try {
            KnowledgeSyncJob job = jobs.saveAndFlush(KnowledgeSyncJob.builder()
                    .id(UUID.randomUUID())
                    .documentId(document.getId())
                    .versionId(targetVersion.getId())
                    .jobType(jobType == null || jobType.isBlank() ? JOB_TYPE_INDEX_VERSION : jobType)
                    .status(KnowledgeSyncJobStatus.PENDING)
                    .attempts(0)
                    .build());
            return toJobResponse(job);
        } catch (DataIntegrityViolationException duplicateActiveJob) {
            throw new ConflictException("Phiên bản tài liệu này đã có tác vụ lập chỉ mục đang hoạt động");
        }
    }

    public void triggerAsync(UUID jobId) {
        if (!locallyScheduledJobs.add(jobId)) return;
        Runnable task = () -> {
            try {
                indexingExecutor.execute(() -> {
                    try {
                        worker.processJob(jobId);
                    } catch (Exception exception) {
                        log.warn("Background RAG indexing job {} failed and was rolled back: {}", jobId, exception.getMessage());
                        try {
                            worker.recordInfrastructureFailure(jobId, exception);
                        } catch (Exception recordingFailure) {
                            log.error(
                                    "Could not persist failure state for RAG indexing job {}: {}",
                                    jobId,
                                    recordingFailure.getMessage());
                        }
                    } finally {
                        locallyScheduledJobs.remove(jobId);
                    }
                });
            } catch (RuntimeException rejectedExecution) {
                locallyScheduledJobs.remove(jobId);
                throw rejectedExecution;
            }
        };
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    task.run();
                }
            });
        } else {
            task.run();
        }
    }

    @Scheduled(fixedDelayString = "${app.rag.indexing-poll-ms:15000}")
    public void pollPendingJobs() {
        List<KnowledgeSyncJob> pending = jobs.findTop20ByStatusOrderByCreatedAtAsc(KnowledgeSyncJobStatus.PENDING);
        for (KnowledgeSyncJob job : pending) {
            triggerAsync(job.getId());
        }
    }

    @Transactional(readOnly = true)
    public List<KnowledgeSyncJobResponse> listJobs(UUID documentId) {
        return jobs.findByDocumentIdOrderByCreatedAtDesc(documentId).stream()
                .map(KnowledgeIndexingService::toJobResponse)
                .toList();
    }

    private KnowledgeDocumentVersion resolveTargetVersion(KnowledgeDocument document, UUID requestedVersionId) {
        if (requestedVersionId != null) {
            return versions.findByIdAndDocumentId(requestedVersionId, document.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên bản tài liệu"));
        }
        List<KnowledgeDocumentVersion> all = versions.findByDocumentIdOrderByVersionNumberDesc(document.getId());
        if (all.isEmpty()) {
            throw new ConflictException("Tài liệu chưa có phiên bản tệp để lập chỉ mục");
        }
        return all.get(0);
    }

    private static KnowledgeSyncJobResponse toJobResponse(KnowledgeSyncJob job) {
        return new KnowledgeSyncJobResponse(
                job.getId(),
                job.getDocumentId(),
                job.getVersionId(),
                job.getJobType(),
                job.getStatus(),
                job.getAttempts(),
                job.getErrorDetail(),
                job.getStartedAt(),
                job.getCompletedAt(),
                job.getCreatedAt());
    }
}
