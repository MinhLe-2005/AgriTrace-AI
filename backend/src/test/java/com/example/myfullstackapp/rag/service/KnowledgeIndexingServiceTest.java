package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.rag.chunking.StructuralChunker;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJob;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;
import com.example.myfullstackapp.rag.embedding.EmbeddingClient;
import com.example.myfullstackapp.rag.embedding.EmbeddingPolicyException;
import com.example.myfullstackapp.rag.embedding.EmbeddingPolicyRouter;
import com.example.myfullstackapp.rag.parser.DocumentParserAdapter;
import com.example.myfullstackapp.rag.parser.ParsedDocument;
import com.example.myfullstackapp.rag.parser.ParsedSection;
import com.example.myfullstackapp.rag.repository.KnowledgeChunkRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeSyncJobRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class KnowledgeIndexingServiceTest {
    private final KnowledgeDocumentRepository documents = mock(KnowledgeDocumentRepository.class);
    private final KnowledgeDocumentVersionRepository versions = mock(KnowledgeDocumentVersionRepository.class);
    private final KnowledgeSyncJobRepository jobs = mock(KnowledgeSyncJobRepository.class);
    private final KnowledgeChunkRepository chunks = mock(KnowledgeChunkRepository.class);
    private final DocumentStorageAdapter storage = mock(DocumentStorageAdapter.class);
    private final DocumentParserAdapter parser = mock(DocumentParserAdapter.class);
    private final EmbeddingPolicyRouter policyRouter = mock(EmbeddingPolicyRouter.class);
    private final EmbeddingClient embeddingClient = mock(EmbeddingClient.class);

    private KnowledgeIndexingWorker worker;

    @BeforeEach
    void setUp() {
        worker = new KnowledgeIndexingWorker(
                documents,
                versions,
                jobs,
                chunks,
                storage,
                parser,
                new StructuralChunker(),
                policyRouter,
                List.of(embeddingClient),
                new ObjectMapper(),
                2);
        when(documents.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(versions.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(jobs.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(embeddingClient.supports("GEMINI")).thenReturn(true);
    }

    @Test
    void indexesChunksAtomicallyAndPublishesDocument() {
        UUID docId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        KnowledgeDocument doc = baseDoc(docId, KnowledgeDocumentStatus.APPROVED, null);
        KnowledgeDocumentVersion ver = baseVersion(versionId, doc);
        KnowledgeSyncJob job = baseJob(jobId, docId, versionId);
        KnowledgeEmbeddingProfile profile = KnowledgeEmbeddingProfile.builder()
                .code("gemini-embedding-001-1024").provider("GEMINI").model("gemini-embedding-001")
                .dimensions(1024).externalProcessing(true).active(true).build();

        when(jobs.findByIdForUpdate(jobId)).thenReturn(Optional.of(job));
        when(documents.findById(docId)).thenReturn(Optional.of(doc));
        when(versions.findByIdAndDocumentId(versionId, docId)).thenReturn(Optional.of(ver));
        when(storage.load(ver.getStorageKey())).thenReturn(new ByteArrayResource("hello".getBytes(StandardCharsets.UTF_8)));
        when(parser.parse(any(), eq("text/plain"), eq("guide.txt"))).thenReturn(new ParsedDocument(
                "v1", "AgriTrace guide", List.of(new ParsedSection("Intro", null, "AgriTrace guide")), false));
        when(policyRouter.selectProfile(doc)).thenReturn(profile);
        when(embeddingClient.embedDocuments(eq(profile), any())).thenReturn(List.of(new float[] {0.1f, 0.2f}));

        var result = worker.processJob(jobId);

        assertEquals(KnowledgeSyncJobStatus.SUCCEEDED, result.status());
        assertEquals(KnowledgeIndexingStatus.INDEXED, ver.getIndexingStatus());
        assertEquals(KnowledgeDocumentStatus.PUBLISHED, doc.getStatus());
        assertEquals(versionId, doc.getCurrentVersionId());
        assertNotNull(doc.getPublishedAt());
        verify(chunks).replaceVersionChunks(eq(versionId), any());
        verify(documents).incrementRevision();
    }

    @Test
    void ocrRequiredMarksVersionWithoutReplacingLivePublishedVersion() {
        UUID docId = UUID.randomUUID();
        UUID liveVersionId = UUID.randomUUID();
        UUID newVersionId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        KnowledgeDocument doc = baseDoc(docId, KnowledgeDocumentStatus.PUBLISHED, liveVersionId);
        KnowledgeDocumentVersion newVer = baseVersion(newVersionId, doc);
        KnowledgeSyncJob job = baseJob(jobId, docId, newVersionId);

        when(jobs.findByIdForUpdate(jobId)).thenReturn(Optional.of(job));
        when(documents.findById(docId)).thenReturn(Optional.of(doc));
        when(versions.findByIdAndDocumentId(newVersionId, docId)).thenReturn(Optional.of(newVer));
        when(storage.load(newVer.getStorageKey())).thenReturn(new ByteArrayResource(new byte[] {1, 2}));
        when(parser.parse(any(), any(), any())).thenReturn(new ParsedDocument("v1", "", List.of(), true));

        var result = worker.processJob(jobId);

        assertEquals(KnowledgeSyncJobStatus.FAILED, result.status());
        assertEquals(KnowledgeIndexingStatus.OCR_REQUIRED, newVer.getIndexingStatus());
        assertEquals(liveVersionId, doc.getCurrentVersionId());
        assertEquals(KnowledgeDocumentStatus.PUBLISHED, doc.getStatus());
        verify(embeddingClient, never()).embedDocuments(any(), any());
    }

    @Test
    void policyBlockFailsPermanentlyWithoutRetryOrReplacingLiveVersion() {
        UUID docId = UUID.randomUUID();
        UUID liveVersionId = UUID.randomUUID();
        UUID newVersionId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        KnowledgeDocument doc = baseDoc(docId, KnowledgeDocumentStatus.PUBLISHED, liveVersionId);
        doc.setSensitivity(KnowledgeSensitivity.RESTRICTED);
        KnowledgeDocumentVersion newVer = baseVersion(newVersionId, doc);
        KnowledgeSyncJob job = baseJob(jobId, docId, newVersionId);

        when(jobs.findByIdForUpdate(jobId)).thenReturn(Optional.of(job));
        when(documents.findById(docId)).thenReturn(Optional.of(doc));
        when(versions.findByIdAndDocumentId(newVersionId, docId)).thenReturn(Optional.of(newVer));
        when(storage.load(newVer.getStorageKey())).thenReturn(new ByteArrayResource("secret".getBytes(StandardCharsets.UTF_8)));
        when(parser.parse(any(), any(), any())).thenReturn(new ParsedDocument(
                "v1", "secret", List.of(new ParsedSection("Sec", null, "secret")), false));
        when(policyRouter.selectProfile(doc)).thenThrow(new EmbeddingPolicyException("Local embedding required"));

        var result = worker.processJob(jobId);

        assertEquals(KnowledgeSyncJobStatus.FAILED, result.status());
        assertEquals(KnowledgeIndexingStatus.FAILED, newVer.getIndexingStatus());
        assertEquals(liveVersionId, doc.getCurrentVersionId());
        verify(embeddingClient, never()).embedDocuments(any(), any());
    }

    @Test
    void transientFailureRetriesThenFailsWithoutReplacingLiveVersion() {
        UUID docId = UUID.randomUUID();
        UUID liveVersionId = UUID.randomUUID();
        UUID newVersionId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        KnowledgeDocument doc = baseDoc(docId, KnowledgeDocumentStatus.PUBLISHED, liveVersionId);
        KnowledgeDocumentVersion newVer = baseVersion(newVersionId, doc);
        KnowledgeSyncJob job = baseJob(jobId, docId, newVersionId);
        KnowledgeEmbeddingProfile profile = KnowledgeEmbeddingProfile.builder()
                .code("gemini-embedding-001-1024").provider("GEMINI").model("gemini-embedding-001")
                .dimensions(1024).externalProcessing(true).active(true).build();

        when(jobs.findByIdForUpdate(jobId)).thenReturn(Optional.of(job));
        when(documents.findById(docId)).thenReturn(Optional.of(doc));
        when(versions.findByIdAndDocumentId(newVersionId, docId)).thenReturn(Optional.of(newVer));
        when(storage.load(newVer.getStorageKey())).thenReturn(new ByteArrayResource("hello".getBytes(StandardCharsets.UTF_8)));
        when(parser.parse(any(), any(), any())).thenReturn(new ParsedDocument(
                "v1", "hello", List.of(new ParsedSection("Intro", null, "hello")), false));
        when(policyRouter.selectProfile(doc)).thenReturn(profile);
        when(embeddingClient.embedDocuments(any(), any())).thenThrow(new RuntimeException("Gemini timeout"));

        var attempt1 = worker.processJob(jobId);
        assertEquals(KnowledgeSyncJobStatus.PENDING, attempt1.status());
        assertEquals(1, attempt1.attempts());

        var attempt2 = worker.processJob(jobId);
        assertEquals(KnowledgeSyncJobStatus.FAILED, attempt2.status());
        assertEquals(2, attempt2.attempts());
        assertEquals(KnowledgeIndexingStatus.FAILED, newVer.getIndexingStatus());
        assertEquals(liveVersionId, doc.getCurrentVersionId());
    }

    @Test
    void rolledBackInfrastructureFailureIsCountedInANewTransaction() {
        UUID docId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        KnowledgeDocument doc = baseDoc(docId, KnowledgeDocumentStatus.APPROVED, null);
        KnowledgeDocumentVersion ver = baseVersion(versionId, doc);
        KnowledgeSyncJob job = baseJob(jobId, docId, versionId);

        when(jobs.findByIdForUpdate(jobId)).thenReturn(Optional.of(job));
        when(versions.findById(versionId)).thenReturn(Optional.of(ver));

        var first = worker.recordInfrastructureFailure(jobId, new RuntimeException("database unavailable"));
        assertEquals(KnowledgeSyncJobStatus.PENDING, first.status());
        assertEquals(1, first.attempts());
        assertEquals(KnowledgeIndexingStatus.PENDING, ver.getIndexingStatus());

        var second = worker.recordInfrastructureFailure(jobId, new RuntimeException("database unavailable"));
        assertEquals(KnowledgeSyncJobStatus.FAILED, second.status());
        assertEquals(2, second.attempts());
        assertEquals(KnowledgeIndexingStatus.FAILED, ver.getIndexingStatus());
        assertNotNull(second.completedAt());
    }

    private static KnowledgeDocument baseDoc(UUID id, KnowledgeDocumentStatus status, UUID currentVersionId) {
        return KnowledgeDocument.builder()
                .id(id)
                .title("Guide")
                .sourceType(KnowledgeSourceType.UPLOAD)
                .status(status)
                .sensitivity(KnowledgeSensitivity.PUBLIC)
                .allowExternalProcessing(true)
                .language(KnowledgeLanguage.VI)
                .currentVersionId(currentVersionId)
                .allowedRoles(new LinkedHashSet<>())
                .createdBy("admin@example.com")
                .build();
    }

    private static KnowledgeDocumentVersion baseVersion(UUID id, KnowledgeDocument doc) {
        return KnowledgeDocumentVersion.builder()
                .id(id)
                .document(doc)
                .versionNumber(1)
                .originalFilename("guide.txt")
                .storageKey(doc.getId() + "/" + id + "/guide.txt")
                .mimeType("text/plain")
                .byteSize(10)
                .sha256("a".repeat(64))
                .indexingStatus(KnowledgeIndexingStatus.PENDING)
                .createdBy("admin@example.com")
                .build();
    }

    private static KnowledgeSyncJob baseJob(UUID jobId, UUID docId, UUID versionId) {
        return KnowledgeSyncJob.builder()
                .id(jobId)
                .documentId(docId)
                .versionId(versionId)
                .jobType(KnowledgeIndexingService.JOB_TYPE_INDEX_VERSION)
                .status(KnowledgeSyncJobStatus.PENDING)
                .attempts(0)
                .build();
    }
}
