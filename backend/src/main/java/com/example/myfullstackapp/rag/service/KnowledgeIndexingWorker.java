package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.rag.chunking.ChunkCandidate;
import com.example.myfullstackapp.rag.chunking.StructuralChunker;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJob;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncJobResponse;
import com.example.myfullstackapp.rag.embedding.EmbeddingClient;
import com.example.myfullstackapp.rag.embedding.EmbeddingPolicyException;
import com.example.myfullstackapp.rag.embedding.EmbeddingPolicyRouter;
import com.example.myfullstackapp.rag.parser.DocumentParserAdapter;
import com.example.myfullstackapp.rag.parser.ParsedDocument;
import com.example.myfullstackapp.rag.repository.KnowledgeChunkRecord;
import com.example.myfullstackapp.rag.repository.KnowledgeChunkRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeSyncJobRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.PersistenceException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Executes one indexing job inside a real Spring-managed transaction.
 *
 * <p>The pessimistic job lock serializes duplicate triggers for the same job. The database's
 * active-job unique index prevents two different jobs from indexing the same version at once.
 * Chunk replacement, version publication, document publication and revision invalidation are
 * committed atomically.</p>
 */
@Service
public class KnowledgeIndexingWorker {
    private final KnowledgeDocumentRepository documents;
    private final KnowledgeDocumentVersionRepository versions;
    private final KnowledgeSyncJobRepository jobs;
    private final KnowledgeChunkRepository chunks;
    private final DocumentStorageAdapter storage;
    private final DocumentParserAdapter parser;
    private final StructuralChunker chunker;
    private final EmbeddingPolicyRouter policyRouter;
    private final List<EmbeddingClient> embeddingClients;
    private final ObjectMapper objectMapper;
    private final int maxAttempts;

    public KnowledgeIndexingWorker(
            KnowledgeDocumentRepository documents,
            KnowledgeDocumentVersionRepository versions,
            KnowledgeSyncJobRepository jobs,
            KnowledgeChunkRepository chunks,
            DocumentStorageAdapter storage,
            DocumentParserAdapter parser,
            StructuralChunker chunker,
            EmbeddingPolicyRouter policyRouter,
            List<EmbeddingClient> embeddingClients,
            ObjectMapper objectMapper,
            @Value("${app.rag.max-indexing-attempts:3}") int maxAttempts) {
        this.documents = documents;
        this.versions = versions;
        this.jobs = jobs;
        this.chunks = chunks;
        this.storage = storage;
        this.parser = parser;
        this.chunker = chunker;
        this.policyRouter = policyRouter;
        this.embeddingClients = embeddingClients;
        this.objectMapper = objectMapper;
        this.maxAttempts = Math.max(1, maxAttempts);
    }

    @Transactional
    public KnowledgeSyncJobResponse processJob(UUID jobId) {
        KnowledgeSyncJob job = jobs.findByIdForUpdate(jobId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tác vụ lập chỉ mục"));
        if (job.getStatus() != KnowledgeSyncJobStatus.PENDING) {
            return toJobResponse(job);
        }

        KnowledgeDocument document = documents.findById(job.getDocumentId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài liệu tri thức"));
        KnowledgeDocumentVersion version = versions.findByIdAndDocumentId(job.getVersionId(), document.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên bản tài liệu"));

        job.setStatus(KnowledgeSyncJobStatus.RUNNING);
        job.setStartedAt(Instant.now());
        job.setAttempts(job.getAttempts() + 1);
        job.setErrorDetail(null);
        jobs.saveAndFlush(job);

        version.setIndexingStatus(KnowledgeIndexingStatus.INDEXING);
        version.setIndexingError(null);
        versions.saveAndFlush(version);

        try {
            byte[] bytes = readBytes(storage.load(version.getStorageKey()));
            ParsedDocument parsed = parser.parse(bytes, version.getMimeType(), version.getOriginalFilename());
            version.setParserVersion(parsed.parserVersion());

            if (parsed.ocrRequired()) {
                return failPermanently(
                        job,
                        version,
                        KnowledgeIndexingStatus.OCR_REQUIRED,
                        "Tài liệu chỉ chứa hình ảnh hoặc không trích xuất được văn bản (OCR chưa được bật)");
            }

            List<ChunkCandidate> candidates = chunker.chunk(parsed);
            if (candidates.isEmpty()) {
                return failPermanently(
                        job,
                        version,
                        KnowledgeIndexingStatus.OCR_REQUIRED,
                        "Không có đoạn văn bản hợp lệ nào để lập chỉ mục");
            }

            KnowledgeEmbeddingProfile profile = policyRouter.selectProfile(document);
            EmbeddingClient client = findClient(profile.getProvider());
            List<String> texts = candidates.stream().map(ChunkCandidate::content).toList();
            List<float[]> vectors = client.embedDocuments(profile, texts);
            if (vectors.size() != candidates.size()) {
                throw new IllegalStateException("Số lượng vector embedding không khớp số lượng chunk");
            }

            List<KnowledgeChunkRecord> records = new ArrayList<>(candidates.size());
            for (int i = 0; i < candidates.size(); i++) {
                ChunkCandidate candidate = candidates.get(i);
                records.add(new KnowledgeChunkRecord(
                        UUID.randomUUID(),
                        version.getId(),
                        candidate.sequenceNumber(),
                        candidate.headingPath(),
                        candidate.pageNumber(),
                        candidate.content(),
                        candidate.tokenCount(),
                        profile.getCode(),
                        vectors.get(i),
                        serializeMetadata(document, version, candidate)));
            }

            chunks.replaceVersionChunks(version.getId(), records);
            version.setIndexingStatus(KnowledgeIndexingStatus.INDEXED);
            version.setIndexingError(null);
            versions.saveAndFlush(version);

            document.setCurrentVersionId(version.getId());
            document.setStatus(KnowledgeDocumentStatus.PUBLISHED);
            document.setPublishedAt(Instant.now());
            documents.saveAndFlush(document);
            documents.incrementRevision();

            job.setStatus(KnowledgeSyncJobStatus.SUCCEEDED);
            job.setCompletedAt(Instant.now());
            job.setErrorDetail(null);
            return toJobResponse(jobs.saveAndFlush(job));
        } catch (DataAccessException | PersistenceException persistenceFailure) {
            // Never convert persistence failures into a successful transaction. Let Spring roll
            // back chunks, publication state and revision as one atomic unit.
            throw persistenceFailure;
        } catch (EmbeddingPolicyException policyException) {
            return failPermanently(
                    job, version, KnowledgeIndexingStatus.FAILED, policyException.getMessage());
        } catch (RuntimeException exception) {
            String message = truncateError(exception.getMessage());
            if (job.getAttempts() < maxAttempts) {
                version.setIndexingStatus(KnowledgeIndexingStatus.PENDING);
                version.setIndexingError("Thử lại lần " + job.getAttempts() + "/" + maxAttempts + ": " + message);
                versions.saveAndFlush(version);

                job.setStatus(KnowledgeSyncJobStatus.PENDING);
                job.setErrorDetail(message);
                return toJobResponse(jobs.saveAndFlush(job));
            }
            return failPermanently(job, version, KnowledgeIndexingStatus.FAILED, message);
        }
    }

    /**
     * Persists an infrastructure/database failure after the indexing transaction has rolled back.
     * This must be invoked through the Spring proxy (the orchestrator does that), otherwise a
     * rollback would also erase the attempt counter and the scheduler could retry forever.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public KnowledgeSyncJobResponse recordInfrastructureFailure(UUID jobId, Exception failure) {
        KnowledgeSyncJob job = jobs.findByIdForUpdate(jobId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tác vụ lập chỉ mục"));
        if (job.getStatus() != KnowledgeSyncJobStatus.PENDING
                && job.getStatus() != KnowledgeSyncJobStatus.RUNNING) {
            return toJobResponse(job);
        }

        KnowledgeDocumentVersion version = versions.findById(job.getVersionId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên bản tài liệu"));
        int attempts = job.getAttempts() + 1;
        String message = truncateError(failure == null ? null : failure.getMessage());
        job.setAttempts(attempts);
        job.setErrorDetail(message);

        if (attempts < maxAttempts) {
            job.setStatus(KnowledgeSyncJobStatus.PENDING);
            job.setCompletedAt(null);
            version.setIndexingStatus(KnowledgeIndexingStatus.PENDING);
            version.setIndexingError("Thử lại lần " + attempts + "/" + maxAttempts + ": " + message);
        } else {
            job.setStatus(KnowledgeSyncJobStatus.FAILED);
            job.setCompletedAt(Instant.now());
            version.setIndexingStatus(KnowledgeIndexingStatus.FAILED);
            version.setIndexingError(message);
        }
        versions.saveAndFlush(version);
        return toJobResponse(jobs.saveAndFlush(job));
    }

    private KnowledgeSyncJobResponse failPermanently(
            KnowledgeSyncJob job,
            KnowledgeDocumentVersion version,
            KnowledgeIndexingStatus indexingStatus,
            String reason) {
        String message = truncateError(reason);
        version.setIndexingStatus(indexingStatus);
        version.setIndexingError(message);
        versions.saveAndFlush(version);

        job.setStatus(KnowledgeSyncJobStatus.FAILED);
        job.setCompletedAt(Instant.now());
        job.setErrorDetail(message);
        return toJobResponse(jobs.saveAndFlush(job));
    }

    private EmbeddingClient findClient(String provider) {
        return embeddingClients.stream()
                .filter(client -> client.supports(provider))
                .findFirst()
                .orElseThrow(() -> new EmbeddingPolicyException(
                        "Chưa cấu hình embedding client cho provider: " + provider));
    }

    private String serializeMetadata(
            KnowledgeDocument document, KnowledgeDocumentVersion version, ChunkCandidate candidate) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "documentId", document.getId().toString(),
                    "title", document.getTitle(),
                    "filename", version.getOriginalFilename(),
                    "language", document.getLanguage().name(),
                    "sensitivity", document.getSensitivity().name(),
                    "sequenceNumber", candidate.sequenceNumber()));
        } catch (Exception exception) {
            return "{}";
        }
    }

    private static byte[] readBytes(Resource resource) {
        try (var input = resource.getInputStream()) {
            return input.readAllBytes();
        } catch (IOException exception) {
            throw new IllegalStateException("Không thể đọc tệp từ kho lưu trữ: " + exception.getMessage(), exception);
        }
    }

    private static String truncateError(String message) {
        if (message == null || message.isBlank()) return "Lỗi không xác định khi lập chỉ mục";
        String trimmed = message.trim();
        return trimmed.length() <= 1000 ? trimmed : trimmed.substring(0, 1000);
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
