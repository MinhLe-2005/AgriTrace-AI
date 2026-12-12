package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.rag.chunking.ChunkCandidate;
import com.example.myfullstackapp.rag.chunking.StructuralChunker;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeDocumentResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeDocumentUpdateRequest;
import com.example.myfullstackapp.rag.dto.KnowledgePreviewResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeVersionResponse;
import com.example.myfullstackapp.rag.parser.DocumentParserAdapter;
import com.example.myfullstackapp.rag.parser.ParsedDocument;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.example.myfullstackapp.rag.storage.KnowledgeUploadValidator;
import com.example.myfullstackapp.rag.storage.StoredDocument;
import com.example.myfullstackapp.rag.storage.ValidatedUpload;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class KnowledgeDocumentService {
    private final KnowledgeDocumentRepository documents;
    private final KnowledgeDocumentVersionRepository versions;
    private final KnowledgeUploadValidator uploadValidator;
    private final DocumentStorageAdapter storage;
    private final DocumentParserAdapter parser;
    private final StructuralChunker chunker;

    @Transactional(readOnly = true)
    public List<KnowledgeDocumentResponse> list(KnowledgeDocumentStatus status) {
        List<KnowledgeDocument> result = status == null
                ? documents.findAllByOrderByUpdatedAtDesc()
                : documents.findByStatusOrderByUpdatedAtDesc(status);
        if (result.isEmpty()) {
            return List.of();
        }
        List<UUID> documentIds = result.stream().map(KnowledgeDocument::getId).toList();
        Map<UUID, List<KnowledgeDocumentVersion>> versionsByDocument = versions
                .findByDocumentIdInOrderByVersionNumberDesc(documentIds)
                .stream()
                .collect(Collectors.groupingBy(
                        version -> version.getDocument().getId(),
                        LinkedHashMap::new,
                        Collectors.toList()));
        return result.stream()
                .map(doc -> toResponse(doc, versionsByDocument.getOrDefault(doc.getId(), List.of())))
                .toList();
    }

    @Transactional(readOnly = true)
    public KnowledgeDocumentResponse get(UUID id) {
        return toResponse(findDocument(id));
    }

    @Transactional
    public KnowledgeDocumentResponse create(
            String title,
            String description,
            KnowledgeLanguage language,
            KnowledgeSensitivity sensitivity,
            Set<RoleName> allowedRoles,
            MultipartFile file,
            String actorEmail) {
        return create(title, description, language, sensitivity, null, allowedRoles, file, actorEmail);
    }

    @Transactional
    public KnowledgeDocumentResponse create(
            String title,
            String description,
            KnowledgeLanguage language,
            KnowledgeSensitivity sensitivity,
            Boolean allowExternalProcessing,
            Set<RoleName> allowedRoles,
            MultipartFile file,
            String actorEmail) {
        ValidatedUpload upload = uploadValidator.validate(file);
        validateMetadata(title, sensitivity, allowedRoles);
        String actor = requireActor(actorEmail);
        UUID documentId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        StoredDocument stored = storage.store(documentId, versionId, upload);
        try {
            KnowledgeDocument document = documents.saveAndFlush(KnowledgeDocument.builder()
                    .id(documentId)
                    .title(title.trim())
                    .description(trimToNull(description))
                    .sourceType(KnowledgeSourceType.UPLOAD)
                    .status(KnowledgeDocumentStatus.DRAFT)
                    .sensitivity(sensitivity)
                    .allowExternalProcessing(resolveExternalProcessing(sensitivity, allowExternalProcessing))
                    .language(language)
                    .allowedRoles(normalizeRoles(sensitivity, allowedRoles))
                    .createdBy(actor)
                    .build());
            KnowledgeDocumentVersion version = versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                    .id(versionId)
                    .document(document)
                    .versionNumber(1)
                    .originalFilename(upload.safeFilename())
                    .storageKey(stored.storageKey())
                    .mimeType(upload.mimeType())
                    .byteSize(upload.byteSize())
                    .sha256(upload.sha256())
                    .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                    .reviewStatus(KnowledgeVersionReviewStatus.DRAFT)
                    .createdBy(actor)
                    .build());
            document.setCurrentVersionId(version.getId());
            documents.saveAndFlush(document);
            return toResponse(document);
        } catch (RuntimeException exception) {
            storage.delete(stored.storageKey());
            throw exception;
        }
    }

    @Transactional
    public KnowledgeDocumentResponse addVersion(UUID documentId, MultipartFile file, String actorEmail) {
        KnowledgeDocument document = findDocument(documentId);
        if (document.getStatus() != KnowledgeDocumentStatus.DRAFT
                && document.getStatus() != KnowledgeDocumentStatus.REJECTED
                && document.getStatus() != KnowledgeDocumentStatus.PUBLISHED) {
            throw new ConflictException("Chỉ có thể tải phiên bản mới cho tài liệu nháp, bị từ chối hoặc đang xuất bản");
        }
        if (document.getStatus() == KnowledgeDocumentStatus.PUBLISHED) {
            KnowledgeDocumentVersion latest = versions.findByDocumentIdOrderByVersionNumberDesc(documentId)
                    .stream()
                    .findFirst()
                    .orElse(null);
            if (latest != null
                    && !latest.getId().equals(document.getCurrentVersionId())
                    && latest.getReviewStatus() != KnowledgeVersionReviewStatus.REJECTED) {
                throw new ConflictException("Hãy hoàn tất hoặc từ chối phiên bản đang chờ trước khi tải phiên bản mới");
            }
        }
        ValidatedUpload upload = uploadValidator.validate(file);
        String actor = requireActor(actorEmail);
        UUID versionId = UUID.randomUUID();
        StoredDocument stored = storage.store(documentId, versionId, upload);
        try {
            int versionNumber = versions.countByDocumentId(documentId) + 1;
            KnowledgeDocumentVersion version = versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                    .id(versionId)
                    .document(document)
                    .versionNumber(versionNumber)
                    .originalFilename(upload.safeFilename())
                    .storageKey(stored.storageKey())
                    .mimeType(upload.mimeType())
                    .byteSize(upload.byteSize())
                    .sha256(upload.sha256())
                    .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                    .reviewStatus(KnowledgeVersionReviewStatus.DRAFT)
                    .createdBy(actor)
                    .build());
            // Keep live currentVersionId intact for PUBLISHED documents until the new version is indexed atomically.
            if (document.getStatus() != KnowledgeDocumentStatus.PUBLISHED) {
                document.setCurrentVersionId(version.getId());
                document.setStatus(KnowledgeDocumentStatus.DRAFT);
                document.setReviewNote(null);
            }
            documents.saveAndFlush(document);
            return toResponse(document);
        } catch (RuntimeException exception) {
            storage.delete(stored.storageKey());
            throw exception;
        }
    }

    @Transactional
    public KnowledgeDocumentResponse update(UUID id, KnowledgeDocumentUpdateRequest request) {
        KnowledgeDocument document = findDocument(id);
        requireEditable(document);
        if (document.getStatus() == KnowledgeDocumentStatus.PUBLISHED
                && request.sensitivity() == KnowledgeSensitivity.RESTRICTED
                && document.getSensitivity() != KnowledgeSensitivity.RESTRICTED) {
            throw new ConflictException(
                    "Tài liệu đã xuất bản không thể chuyển trực tiếp sang RESTRICTED; vui lòng lưu trữ và lập chỉ mục lại bằng local embedding");
        }
        validateMetadata(request.title(), request.sensitivity(), request.allowedRoles());
        Set<RoleName> normalizedRoles = normalizeRoles(request.sensitivity(), request.allowedRoles());
        boolean allowExternal = resolveExternalProcessing(request.sensitivity(), request.allowExternalProcessing());
        boolean accessChanged = document.getSensitivity() != request.sensitivity()
                || document.isAllowExternalProcessing() != allowExternal
                || !document.getAllowedRoles().equals(normalizedRoles);
        document.setTitle(request.title().trim());
        document.setDescription(trimToNull(request.description()));
        document.setLanguage(request.language());
        document.setSensitivity(request.sensitivity());
        document.setAllowExternalProcessing(allowExternal);
        document.setAllowedRoles(normalizedRoles);
        KnowledgeDocument saved = documents.saveAndFlush(document);
        if (accessChanged) {
            documents.incrementRevision();
        }
        return toResponse(saved);
    }

    @Transactional
    public KnowledgeDocumentResponse submitForReview(UUID id) {
        return submitForReview(id, null);
    }

    @Transactional
    public KnowledgeDocumentResponse submitForReview(UUID id, UUID requestedVersionId) {
        KnowledgeDocument document = findDocument(id);
        if (document.getStatus() == KnowledgeDocumentStatus.ARCHIVED) {
            throw new ConflictException("Không thể gửi duyệt tài liệu đã lưu trữ");
        }
        KnowledgeDocumentVersion version = resolveReviewVersion(document, requestedVersionId);
        if (version.getReviewStatus() != KnowledgeVersionReviewStatus.DRAFT
                && version.getReviewStatus() != KnowledgeVersionReviewStatus.REJECTED) {
            throw new ConflictException("Chỉ phiên bản nháp hoặc bị từ chối mới có thể gửi duyệt");
        }
        version.setReviewStatus(KnowledgeVersionReviewStatus.IN_REVIEW);
        version.setReviewedAt(null);
        version.setReviewedBy(null);
        version.setReviewNote(null);
        versions.saveAndFlush(version);

        if (document.getPublishedAt() == null) {
            document.setStatus(KnowledgeDocumentStatus.IN_REVIEW);
        }
        document.setSubmittedAt(Instant.now());
        document.setReviewedAt(null);
        document.setReviewedBy(null);
        document.setReviewNote(null);
        return toResponse(documents.saveAndFlush(document));
    }

    @Transactional
    public KnowledgeDocumentResponse approve(UUID id, String note, String actorEmail) {
        return approve(id, null, note, actorEmail);
    }

    @Transactional
    public KnowledgeDocumentResponse approve(UUID id, UUID requestedVersionId, String note, String actorEmail) {
        KnowledgeDocument document = findDocument(id);
        KnowledgeDocumentVersion version = requireVersionInReview(document, requestedVersionId);
        String actor = requireActor(actorEmail);
        Instant reviewedAt = Instant.now();
        version.setReviewStatus(KnowledgeVersionReviewStatus.APPROVED);
        version.setReviewedAt(reviewedAt);
        version.setReviewedBy(actor);
        version.setReviewNote(trimToNull(note));
        versions.saveAndFlush(version);

        if (document.getPublishedAt() == null) {
            document.setStatus(KnowledgeDocumentStatus.APPROVED);
        }
        document.setReviewedAt(reviewedAt);
        document.setReviewedBy(actor);
        document.setReviewNote(trimToNull(note));
        return toResponse(documents.saveAndFlush(document));
    }

    @Transactional
    public KnowledgeDocumentResponse reject(UUID id, String note, String actorEmail) {
        return reject(id, null, note, actorEmail);
    }

    @Transactional
    public KnowledgeDocumentResponse reject(UUID id, UUID requestedVersionId, String note, String actorEmail) {
        KnowledgeDocument document = findDocument(id);
        KnowledgeDocumentVersion version = requireVersionInReview(document, requestedVersionId);
        if (note == null || note.isBlank()) {
            throw new IllegalArgumentException("Vui lòng nhập lý do từ chối tài liệu");
        }
        String actor = requireActor(actorEmail);
        Instant reviewedAt = Instant.now();
        version.setReviewStatus(KnowledgeVersionReviewStatus.REJECTED);
        version.setReviewedAt(reviewedAt);
        version.setReviewedBy(actor);
        version.setReviewNote(note.trim());
        versions.saveAndFlush(version);

        if (document.getPublishedAt() == null) {
            document.setStatus(KnowledgeDocumentStatus.REJECTED);
        }
        document.setReviewedAt(reviewedAt);
        document.setReviewedBy(actor);
        document.setReviewNote(note.trim());
        return toResponse(documents.saveAndFlush(document));
    }

    @Transactional
    public KnowledgeDocumentResponse archive(UUID id, String actorEmail) {
        KnowledgeDocument document = findDocument(id);
        if (document.getStatus() == KnowledgeDocumentStatus.ARCHIVED) {
            throw new ConflictException("Tài liệu đã được lưu trữ trước đó");
        }
        requireActor(actorEmail);
        document.setStatus(KnowledgeDocumentStatus.ARCHIVED);
        document.setArchivedAt(Instant.now());
        KnowledgeDocument saved = documents.saveAndFlush(document);
        documents.incrementRevision();
        return toResponse(saved);
    }

    @Transactional(readOnly = true)
    public KnowledgeDownload download(UUID documentId, UUID versionId) {
        KnowledgeDocumentVersion version = versions.findByIdAndDocumentId(versionId, documentId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên bản tài liệu"));
        return new KnowledgeDownload(
                storage.load(version.getStorageKey()),
                version.getOriginalFilename(),
                version.getMimeType());
    }

    @Transactional(readOnly = true)
    public KnowledgePreviewResponse previewVersion(UUID documentId, UUID versionId) {
        KnowledgeDocumentVersion version = versions.findByIdAndDocumentId(versionId, documentId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên bản tài liệu"));
        byte[] bytes;
        try (var input = storage.load(version.getStorageKey()).getInputStream()) {
            bytes = input.readAllBytes();
        } catch (IOException exception) {
            throw new IllegalStateException("Không thể đọc tệp tri thức để xem trước", exception);
        }
        ParsedDocument parsed = parser.parse(bytes, version.getMimeType(), version.getOriginalFilename());
        List<ChunkCandidate> candidates = parsed.ocrRequired() ? List.of() : chunker.chunk(parsed);
        List<KnowledgePreviewResponse.ChunkPreview> chunkPreviews = candidates.stream()
                .map(c -> new KnowledgePreviewResponse.ChunkPreview(
                        c.sequenceNumber(), c.headingPath(), c.pageNumber(), c.tokenCount(), c.content()))
                .toList();
        return new KnowledgePreviewResponse(
                documentId,
                version.getId(),
                version.getVersionNumber(),
                version.getOriginalFilename(),
                parsed.parserVersion(),
                parsed.ocrRequired(),
                parsed.fullText(),
                chunkPreviews.size(),
                chunkPreviews);
    }

    private KnowledgeDocumentVersion requireVersionInReview(
            KnowledgeDocument document, UUID requestedVersionId) {
        KnowledgeDocumentVersion version = resolveReviewVersion(document, requestedVersionId);
        if (version.getReviewStatus() != KnowledgeVersionReviewStatus.IN_REVIEW) {
            throw new ConflictException("Phiên bản tài liệu phải ở trạng thái chờ duyệt");
        }
        return version;
    }

    private KnowledgeDocumentVersion resolveReviewVersion(
            KnowledgeDocument document, UUID requestedVersionId) {
        if (requestedVersionId != null) {
            return versions.findByIdAndDocumentId(requestedVersionId, document.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên bản tài liệu"));
        }
        List<KnowledgeDocumentVersion> all = versions.findByDocumentIdOrderByVersionNumberDesc(document.getId());
        if (all.isEmpty()) {
            throw new ConflictException("Tài liệu chưa có phiên bản tệp để xét duyệt");
        }
        return all.get(0);
    }

    private void requireEditable(KnowledgeDocument document) {
        if (document.getStatus() == KnowledgeDocumentStatus.ARCHIVED) {
            throw new ConflictException("Không thể chỉnh sửa tài liệu đã lưu trữ");
        }
    }

    private KnowledgeDocument findDocument(UUID id) {
        return documents.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài liệu tri thức"));
    }

    private static void validateMetadata(
            String title, KnowledgeSensitivity sensitivity, Set<RoleName> allowedRoles) {
        if (title == null || title.isBlank() || title.trim().length() > 240) {
            throw new IllegalArgumentException("Tiêu đề tài liệu phải có từ 1 đến 240 ký tự");
        }
        if (sensitivity == null) throw new IllegalArgumentException("Vui lòng chọn mức độ nhạy cảm");
        if (sensitivity != KnowledgeSensitivity.PUBLIC
                && (allowedRoles == null || allowedRoles.isEmpty())) {
            throw new IllegalArgumentException("Tài liệu nội bộ hoặc hạn chế phải có ít nhất một vai trò được phép");
        }
    }

    private static boolean resolveExternalProcessing(
            KnowledgeSensitivity sensitivity, Boolean requested) {
        if (sensitivity == KnowledgeSensitivity.PUBLIC) {
            return true;
        }
        if (sensitivity == KnowledgeSensitivity.RESTRICTED) {
            return false;
        }
        return Boolean.TRUE.equals(requested);
    }

    private static Set<RoleName> normalizeRoles(KnowledgeSensitivity sensitivity, Set<RoleName> roles) {
        if (sensitivity == KnowledgeSensitivity.PUBLIC) {
            return new LinkedHashSet<>();
        }
        return roles == null ? new LinkedHashSet<>() : new LinkedHashSet<>(roles);
    }

    private static String requireActor(String actorEmail) {
        if (actorEmail == null || actorEmail.isBlank()) {
            throw new IllegalArgumentException("Không xác định được quản trị viên thực hiện thao tác");
        }
        return actorEmail.trim().toLowerCase(java.util.Locale.ROOT);
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private KnowledgeDocumentResponse toResponse(KnowledgeDocument document) {
        return toResponse(document, versions.findByDocumentIdOrderByVersionNumberDesc(document.getId()));
    }

    private KnowledgeDocumentResponse toResponse(
            KnowledgeDocument document, List<KnowledgeDocumentVersion> documentVersions) {
        List<KnowledgeVersionResponse> versionResponses = documentVersions.stream()
                .map(version -> new KnowledgeVersionResponse(
                        version.getId(),
                        version.getVersionNumber(),
                        version.getOriginalFilename(),
                        version.getMimeType(),
                        version.getByteSize(),
                        version.getSha256(),
                        version.getIndexingStatus(),
                        version.getIndexingError(),
                        version.getReviewStatus(),
                        version.getReviewedBy(),
                        version.getReviewNote(),
                        version.getReviewedAt(),
                        version.getCreatedBy(),
                        version.getCreatedAt()))
                .toList();
        return new KnowledgeDocumentResponse(
                document.getId(),
                document.getTitle(),
                document.getDescription(),
                document.getSourceType(),
                document.getStatus(),
                document.getSensitivity(),
                document.isAllowExternalProcessing(),
                document.getLanguage(),
                document.getCurrentVersionId(),
                Set.copyOf(document.getAllowedRoles()),
                document.getCreatedBy(),
                document.getReviewedBy(),
                document.getReviewNote(),
                document.getSubmittedAt(),
                document.getReviewedAt(),
                document.getPublishedAt(),
                document.getArchivedAt(),
                document.getCreatedAt(),
                document.getUpdatedAt(),
                versionResponses);
    }
}
