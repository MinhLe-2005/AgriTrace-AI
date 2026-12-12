package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJob;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeSyncJobRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class KnowledgeIndexingOrchestrationTest {
    private final KnowledgeDocumentRepository documents = mock(KnowledgeDocumentRepository.class);
    private final KnowledgeDocumentVersionRepository versions = mock(KnowledgeDocumentVersionRepository.class);
    private final KnowledgeSyncJobRepository jobs = mock(KnowledgeSyncJobRepository.class);
    private final KnowledgeIndexingWorker worker = mock(KnowledgeIndexingWorker.class);
    private final KnowledgeIndexingService service =
            new KnowledgeIndexingService(documents, versions, jobs, worker, Runnable::run);

    private UUID documentId;
    private UUID versionId;
    private KnowledgeDocumentVersion version;

    @BeforeEach
    void setUp() {
        documentId = UUID.randomUUID();
        versionId = UUID.randomUUID();
        KnowledgeDocument document = KnowledgeDocument.builder()
                .id(documentId).title("Guide").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.APPROVED).sensitivity(KnowledgeSensitivity.PUBLIC)
                .language(KnowledgeLanguage.VI).currentVersionId(versionId)
                .allowedRoles(new LinkedHashSet<>()).createdBy("admin@example.com").build();
        version = KnowledgeDocumentVersion.builder()
                .id(versionId).document(document).versionNumber(1).originalFilename("guide.txt")
                .storageKey("guide/v1.txt").mimeType("text/plain").byteSize(10).sha256("a".repeat(64))
                .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                .reviewStatus(KnowledgeVersionReviewStatus.APPROVED)
                .createdBy("admin@example.com").build();
        when(documents.findById(documentId)).thenReturn(Optional.of(document));
        when(versions.findByIdAndDocumentId(versionId, documentId)).thenReturn(Optional.of(version));
    }

    @Test
    void refusesToQueueVersionThatHasNotBeenApproved() {
        version.setReviewStatus(KnowledgeVersionReviewStatus.DRAFT);

        assertThrows(ConflictException.class, () -> service.enqueueIndexing(documentId, versionId, null));

        verify(jobs, never()).saveAndFlush(any());
    }

    @Test
    void refusesDuplicateActiveJobForSameVersion() {
        when(jobs.existsByVersionIdAndStatusIn(versionId, List.of(
                KnowledgeSyncJobStatus.PENDING, KnowledgeSyncJobStatus.RUNNING))).thenReturn(true);

        assertThrows(ConflictException.class, () -> service.enqueueIndexing(documentId, versionId, null));

        verify(jobs, never()).saveAndFlush(any());
    }

    @Test
    void asyncTriggerDelegatesToTransactionalWorkerThroughBoundedExecutor() {
        UUID jobId = UUID.randomUUID();

        service.triggerAsync(jobId);

        verify(worker).processJob(jobId);
    }

    @Test
    void schedulerDelegatesPendingJobsToWorker() {
        UUID jobId = UUID.randomUUID();
        when(jobs.findTop20ByStatusOrderByCreatedAtAsc(KnowledgeSyncJobStatus.PENDING))
                .thenReturn(List.of(KnowledgeSyncJob.builder()
                        .id(jobId).documentId(documentId).versionId(versionId)
                        .jobType(KnowledgeIndexingService.JOB_TYPE_INDEX_VERSION)
                        .status(KnowledgeSyncJobStatus.PENDING).build()));

        service.pollPendingJobs();

        verify(worker).processJob(jobId);
    }

    @Test
    void coalescesDuplicateLocalTriggersWhileJobIsStillQueued() {
        List<Runnable> queue = new ArrayList<>();
        KnowledgeIndexingService queuedService =
                new KnowledgeIndexingService(documents, versions, jobs, worker, queue::add);
        UUID jobId = UUID.randomUUID();

        queuedService.triggerAsync(jobId);
        queuedService.triggerAsync(jobId);

        assertEquals(1, queue.size());
        queue.get(0).run();
        verify(worker).processJob(jobId);
    }

    @Test
    void recordsInfrastructureFailureAfterWorkerTransactionRollsBack() {
        UUID jobId = UUID.randomUUID();
        RuntimeException databaseFailure = new RuntimeException("database unavailable");
        doThrow(databaseFailure).when(worker).processJob(jobId);

        service.triggerAsync(jobId);

        verify(worker).recordInfrastructureFailure(jobId, databaseFailure);
    }
}
