package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncJobResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncSummaryResponse;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.example.myfullstackapp.rag.storage.StoredDocument;
import com.example.myfullstackapp.rag.storage.ValidatedUpload;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class KnowledgeSyncService {
    private static final String SYSTEM_ACTOR = "system-sync@agritrace.local";

    private final KnowledgeDocumentRepository documents;
    private final KnowledgeDocumentVersionRepository versions;
    private final DocumentStorageAdapter storage;
    private final KnowledgeIndexingService indexingService;
    private final List<String> configuredSources;

    public KnowledgeSyncService(
            KnowledgeDocumentRepository documents,
            KnowledgeDocumentVersionRepository versions,
            DocumentStorageAdapter storage,
            KnowledgeIndexingService indexingService,
            @Value("${app.rag.repository-sources:../docs/AgriTrace_AI_Knowledge_Base.txt}") String repositorySources) {
        this.documents = documents;
        this.versions = versions;
        this.storage = storage;
        this.indexingService = indexingService;
        this.configuredSources = repositorySources == null || repositorySources.isBlank()
                ? List.of()
                : Arrays.stream(repositorySources.split(","))
                        .map(String::trim)
                        .filter(s -> !s.isBlank())
                        .toList();
    }

    @Transactional
    public KnowledgeSyncSummaryResponse syncRepositorySources(boolean triggerImmediately) {
        int checked = 0;
        int queued = 0;
        int skipped = 0;
        List<String> details = new ArrayList<>();
        List<UUID> jobIdsToTrigger = new ArrayList<>();

        for (String configuredPath : configuredSources) {
            Path resolved = resolveSourcePath(configuredPath);
            if (resolved == null || !Files.isRegularFile(resolved)) {
                details.add("Bỏ qua (không tìm thấy tệp): " + configuredPath);
                continue;
            }
            checked++;
            byte[] bytes = readFile(resolved);
            String sha256 = sha256(bytes);
            String filename = resolved.getFileName().toString();
            String title = buildTitleFromFilename(filename);

            Optional<KnowledgeDocument> existingOpt = documents.findBySourceTypeAndTitleIgnoreCase(
                    KnowledgeSourceType.REPOSITORY, title);

            if (existingOpt.isPresent()) {
                KnowledgeDocument existing = existingOpt.get();
                List<KnowledgeDocumentVersion> existingVersions =
                        versions.findByDocumentIdOrderByVersionNumberDesc(existing.getId());
                if (!existingVersions.isEmpty()) {
                    KnowledgeDocumentVersion latest = existingVersions.get(0);
                    if (sha256.equalsIgnoreCase(latest.getSha256())
                            && (latest.getIndexingStatus() == KnowledgeIndexingStatus.INDEXED
                                    || latest.getIndexingStatus() == KnowledgeIndexingStatus.PENDING
                                    || latest.getIndexingStatus() == KnowledgeIndexingStatus.INDEXING)) {
                        skipped++;
                        details.add("Không đổi (bỏ qua): " + filename);
                        continue;
                    }
                }
                UUID newVersionId = UUID.randomUUID();
                ValidatedUpload upload = new ValidatedUpload(filename, mimeFor(filename), bytes, sha256);
                StoredDocument stored = storage.store(existing.getId(), newVersionId, upload);
                int nextVersionNumber = versions.countByDocumentId(existing.getId()) + 1;
                versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                        .id(newVersionId)
                        .document(existing)
                        .versionNumber(nextVersionNumber)
                        .originalFilename(filename)
                        .storageKey(stored.storageKey())
                        .mimeType(upload.mimeType())
                        .byteSize(upload.byteSize())
                        .sha256(sha256)
                        .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                        .reviewStatus(KnowledgeVersionReviewStatus.APPROVED)
                        .reviewedBy(SYSTEM_ACTOR)
                        .reviewedAt(Instant.now())
                        .createdBy(SYSTEM_ACTOR)
                        .build());
                if (existing.getStatus() != KnowledgeDocumentStatus.PUBLISHED) {
                    existing.setStatus(KnowledgeDocumentStatus.APPROVED);
                    existing.setReviewedAt(Instant.now());
                    existing.setReviewedBy(SYSTEM_ACTOR);
                    documents.saveAndFlush(existing);
                }
                KnowledgeSyncJobResponse job = indexingService.enqueueIndexing(
                        existing.getId(), newVersionId, KnowledgeIndexingService.JOB_TYPE_SYNC_REPOSITORY);
                jobIdsToTrigger.add(job.id());
                queued++;
                details.add("Đã tạo phiên bản v" + nextVersionNumber + " và xếp hàng lập chỉ mục: " + filename);
            } else {
                UUID docId = UUID.randomUUID();
                UUID versionId = UUID.randomUUID();
                ValidatedUpload upload = new ValidatedUpload(filename, mimeFor(filename), bytes, sha256);
                StoredDocument stored = storage.store(docId, versionId, upload);
                KnowledgeDocument created = documents.saveAndFlush(KnowledgeDocument.builder()
                        .id(docId)
                        .title(title)
                        .description("Đồng bộ tự động từ kho tài liệu nguồn: " + filename)
                        .sourceType(KnowledgeSourceType.REPOSITORY)
                        .status(KnowledgeDocumentStatus.APPROVED)
                        .sensitivity(KnowledgeSensitivity.PUBLIC)
                        .allowExternalProcessing(true)
                        .language(KnowledgeLanguage.VI)
                        .allowedRoles(new LinkedHashSet<>())
                        .createdBy(SYSTEM_ACTOR)
                        .reviewedBy(SYSTEM_ACTOR)
                        .reviewedAt(Instant.now())
                        .build());
                versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                        .id(versionId)
                        .document(created)
                        .versionNumber(1)
                        .originalFilename(filename)
                        .storageKey(stored.storageKey())
                        .mimeType(upload.mimeType())
                        .byteSize(upload.byteSize())
                        .sha256(sha256)
                        .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                        .reviewStatus(KnowledgeVersionReviewStatus.APPROVED)
                        .reviewedBy(SYSTEM_ACTOR)
                        .reviewedAt(Instant.now())
                        .createdBy(SYSTEM_ACTOR)
                        .build());
                KnowledgeSyncJobResponse job = indexingService.enqueueIndexing(
                        created.getId(), versionId, KnowledgeIndexingService.JOB_TYPE_SYNC_REPOSITORY);
                jobIdsToTrigger.add(job.id());
                queued++;
                details.add("Đã tạo tài liệu mới từ repo và xếp hàng lập chỉ mục: " + filename);
            }
        }

        if (triggerImmediately) {
            for (UUID jobId : jobIdsToTrigger) {
                indexingService.triggerAsync(jobId);
            }
        }
        return new KnowledgeSyncSummaryResponse(checked, queued, skipped, details);
    }

    private static Path resolveSourcePath(String configured) {
        Path direct = Path.of(configured).toAbsolutePath().normalize();
        if (Files.isRegularFile(direct)) return direct;
        if (configured.startsWith("../")) {
            Path fromRoot = Path.of(configured.substring(3)).toAbsolutePath().normalize();
            if (Files.isRegularFile(fromRoot)) return fromRoot;
        }
        return null;
    }

    private static String buildTitleFromFilename(String filename) {
        int dot = filename.lastIndexOf('.');
        String base = dot > 0 ? filename.substring(0, dot) : filename;
        return base.replace('_', ' ').replace('-', ' ').trim();
    }

    private static String mimeFor(String filename) {
        String lower = filename.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        return "text/plain";
    }

    private static byte[] readFile(Path path) {
        try {
            return Files.readAllBytes(path);
        } catch (IOException exception) {
            throw new IllegalStateException("Không thể đọc tệp nguồn repo: " + path, exception);
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 không khả dụng", exception);
        }
    }
}
