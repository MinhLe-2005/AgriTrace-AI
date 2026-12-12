package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.rag.chunking.StructuralChunker;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeDocumentUpdateRequest;
import com.example.myfullstackapp.rag.parser.DefaultDocumentParserAdapter;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.example.myfullstackapp.rag.storage.KnowledgeUploadValidator;
import com.example.myfullstackapp.rag.storage.StoredDocument;
import com.example.myfullstackapp.rag.storage.ValidatedUpload;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class KnowledgeDocumentServiceTest {
    private final KnowledgeDocumentRepository documents = mock(KnowledgeDocumentRepository.class);
    private final KnowledgeDocumentVersionRepository versions = mock(KnowledgeDocumentVersionRepository.class);
    private final KnowledgeUploadValidator validator = mock(KnowledgeUploadValidator.class);
    private final DocumentStorageAdapter storage = mock(DocumentStorageAdapter.class);
    private final KnowledgeDocumentService service = new KnowledgeDocumentService(
            documents, versions, validator, storage, new DefaultDocumentParserAdapter(), new StructuralChunker());

    @BeforeEach
    void setUp() {
        when(documents.saveAndFlush(any(KnowledgeDocument.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(versions.saveAndFlush(any(KnowledgeDocumentVersion.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(versions.findByDocumentIdOrderByVersionNumberDesc(any())).thenReturn(List.of());
    }

    @Test
    void createStoresValidatedFileAndCreatesDraftVersion() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "guide.txt", "text/plain", "guide".getBytes(StandardCharsets.UTF_8));
        when(validator.validate(file)).thenReturn(new ValidatedUpload(
                "guide.txt", "text/plain", "guide".getBytes(StandardCharsets.UTF_8), "a".repeat(64)));
        when(storage.store(any(), any(), any())).thenReturn(new StoredDocument("doc/version/guide.txt"));

        var response = service.create(
                "Hướng dẫn",
                "Mô tả",
                KnowledgeLanguage.VI,
                KnowledgeSensitivity.INTERNAL,
                Set.of(RoleName.ADMIN, RoleName.FARMER),
                file,
                "ADMIN@EXAMPLE.COM");

        assertEquals(KnowledgeDocumentStatus.DRAFT, response.status());
        assertNotNull(response.currentVersionId());
        assertEquals(Set.of(RoleName.ADMIN, RoleName.FARMER), response.allowedRoles());
        verify(storage).store(any(), any(), any());
    }

    @Test
    void internalDocumentRequiresAtLeastOneAllowedRoleBeforeStorage() {
        MockMultipartFile file = new MockMultipartFile("file", "guide.txt", "text/plain", new byte[] {1});
        when(validator.validate(file)).thenReturn(new ValidatedUpload("guide.txt", "text/plain", new byte[] {1}, "a".repeat(64)));

        assertThrows(IllegalArgumentException.class, () -> service.create(
                "Internal",
                null,
                KnowledgeLanguage.EN,
                KnowledgeSensitivity.INTERNAL,
                Set.of(),
                file,
                "admin@example.com"));
        verify(storage, never()).store(any(), any(), any());
    }

    @Test
    void reviewWorkflowEnforcesStateTransitionsAndRequiredRejectReason() {
        UUID id = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        KnowledgeDocument document = KnowledgeDocument.builder()
                .id(id)
                .title("Policy")
                .sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.DRAFT)
                .sensitivity(KnowledgeSensitivity.PUBLIC)
                .language(KnowledgeLanguage.EN)
                .currentVersionId(versionId)
                .allowedRoles(new LinkedHashSet<>())
                .createdBy("admin@example.com")
                .build();
        KnowledgeDocumentVersion version = KnowledgeDocumentVersion.builder()
                .id(versionId).document(document).versionNumber(1).originalFilename("policy.txt")
                .storageKey("policy/v1.txt").mimeType("text/plain").byteSize(10).sha256("a".repeat(64))
                .indexingStatus(com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus.UPLOADED)
                .reviewStatus(KnowledgeVersionReviewStatus.DRAFT)
                .createdBy("admin@example.com").build();
        when(documents.findById(id)).thenReturn(Optional.of(document));
        when(versions.findByDocumentIdOrderByVersionNumberDesc(id)).thenReturn(List.of(version));

        var submitted = service.submitForReview(id);
        assertEquals(KnowledgeDocumentStatus.IN_REVIEW, submitted.status());
        assertEquals(KnowledgeVersionReviewStatus.IN_REVIEW, version.getReviewStatus());
        assertThrows(IllegalArgumentException.class, () -> service.reject(id, " ", "reviewer@example.com"));

        var approved = service.approve(id, "Đạt yêu cầu", "reviewer@example.com");
        assertEquals(KnowledgeDocumentStatus.APPROVED, approved.status());
        assertEquals(KnowledgeVersionReviewStatus.APPROVED, version.getReviewStatus());
        assertEquals("reviewer@example.com", approved.reviewedBy());
        assertThrows(ConflictException.class, () -> service.submitForReview(id));
    }

    @Test
    void publishedDocumentKeepsLiveVersionWhileNewVersionIsReviewed() {
        UUID id = UUID.randomUUID();
        UUID liveVersionId = UUID.randomUUID();
        UUID pendingVersionId = UUID.randomUUID();
        KnowledgeDocument document = KnowledgeDocument.builder()
                .id(id).title("Live policy").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.PUBLISHED).sensitivity(KnowledgeSensitivity.PUBLIC)
                .language(KnowledgeLanguage.VI).currentVersionId(liveVersionId)
                .publishedAt(Instant.now()).allowedRoles(new LinkedHashSet<>())
                .createdBy("admin@example.com").build();
        KnowledgeDocumentVersion pending = KnowledgeDocumentVersion.builder()
                .id(pendingVersionId).document(document).versionNumber(2).originalFilename("policy-v2.txt")
                .storageKey("policy/v2.txt").mimeType("text/plain").byteSize(10).sha256("b".repeat(64))
                .indexingStatus(com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus.UPLOADED)
                .reviewStatus(KnowledgeVersionReviewStatus.DRAFT)
                .createdBy("admin@example.com").build();
        when(documents.findById(id)).thenReturn(Optional.of(document));
        when(versions.findByDocumentIdOrderByVersionNumberDesc(id)).thenReturn(List.of(pending));
        when(versions.findByIdAndDocumentId(pendingVersionId, id)).thenReturn(Optional.of(pending));

        service.submitForReview(id, pendingVersionId);
        assertEquals(KnowledgeDocumentStatus.PUBLISHED, document.getStatus());
        assertEquals(liveVersionId, document.getCurrentVersionId());
        assertEquals(KnowledgeVersionReviewStatus.IN_REVIEW, pending.getReviewStatus());

        service.approve(id, pendingVersionId, "Reviewed", "reviewer@example.com");
        assertEquals(KnowledgeDocumentStatus.PUBLISHED, document.getStatus());
        assertEquals(liveVersionId, document.getCurrentVersionId());
        assertEquals(KnowledgeVersionReviewStatus.APPROVED, pending.getReviewStatus());
    }

    @Test
    void publicDocumentClearsAllowedRolesOnCreateAndUpdate() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "public.txt", "text/plain", "hello".getBytes(StandardCharsets.UTF_8));
        when(validator.validate(file)).thenReturn(new ValidatedUpload(
                "public.txt", "text/plain", "hello".getBytes(StandardCharsets.UTF_8), "b".repeat(64)));
        when(storage.store(any(), any(), any())).thenReturn(new StoredDocument("doc/ver/public.txt"));

        var created = service.create(
                "Public FAQ",
                null,
                KnowledgeLanguage.VI,
                KnowledgeSensitivity.PUBLIC,
                Set.of(RoleName.FARMER),
                file,
                "admin@example.com");
        assertEquals(Set.of(), created.allowedRoles());

        UUID id = UUID.randomUUID();
        KnowledgeDocument internal = KnowledgeDocument.builder()
                .id(id)
                .title("Internal SOP")
                .sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.DRAFT)
                .sensitivity(KnowledgeSensitivity.INTERNAL)
                .language(KnowledgeLanguage.VI)
                .allowedRoles(new LinkedHashSet<>(Set.of(RoleName.WAREHOUSE)))
                .createdBy("admin@example.com")
                .build();
        when(documents.findById(id)).thenReturn(Optional.of(internal));

        var updated = service.update(id, new KnowledgeDocumentUpdateRequest(
                "Now Public SOP",
                "Opened",
                KnowledgeLanguage.VI,
                KnowledgeSensitivity.PUBLIC,
                null,
                Set.of(RoleName.WAREHOUSE)));
        assertEquals(Set.of(), updated.allowedRoles());
        verify(documents).incrementRevision();
    }

    @Test
    void archiveIncrementsRevisionAndBlocksDoubleArchive() {
        UUID id = UUID.randomUUID();
        KnowledgeDocument document = KnowledgeDocument.builder()
                .id(id)
                .title("Old policy")
                .sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.APPROVED)
                .sensitivity(KnowledgeSensitivity.PUBLIC)
                .language(KnowledgeLanguage.EN)
                .allowedRoles(new LinkedHashSet<>())
                .createdBy("admin@example.com")
                .build();
        when(documents.findById(id)).thenReturn(Optional.of(document));

        var archived = service.archive(id, "admin@example.com");
        assertEquals(KnowledgeDocumentStatus.ARCHIVED, archived.status());
        assertNotNull(archived.archivedAt());
        verify(documents).incrementRevision();
        assertThrows(ConflictException.class, () -> service.archive(id, "admin@example.com"));
    }

    @Test
    void listBatchesVersionsInSingleQuery() {
        UUID doc1Id = UUID.randomUUID();
        UUID doc2Id = UUID.randomUUID();
        KnowledgeDocument doc1 = KnowledgeDocument.builder()
                .id(doc1Id).title("Doc 1").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.DRAFT).sensitivity(KnowledgeSensitivity.PUBLIC)
                .language(KnowledgeLanguage.VI).allowedRoles(new LinkedHashSet<>()).createdBy("a@b.c").build();
        KnowledgeDocument doc2 = KnowledgeDocument.builder()
                .id(doc2Id).title("Doc 2").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.DRAFT).sensitivity(KnowledgeSensitivity.PUBLIC)
                .language(KnowledgeLanguage.EN).allowedRoles(new LinkedHashSet<>()).createdBy("a@b.c").build();
        KnowledgeDocumentVersion v1 = KnowledgeDocumentVersion.builder()
                .id(UUID.randomUUID()).document(doc1).versionNumber(1).originalFilename("d1.txt")
                .storageKey("k1").mimeType("text/plain").byteSize(10).sha256("a".repeat(64))
                .indexingStatus(com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus.UPLOADED)
                .createdBy("a@b.c").build();
        when(documents.findAllByOrderByUpdatedAtDesc()).thenReturn(List.of(doc1, doc2));
        when(versions.findByDocumentIdInOrderByVersionNumberDesc(List.of(doc1Id, doc2Id))).thenReturn(List.of(v1));

        var listed = service.list(null);
        assertEquals(2, listed.size());
        assertEquals(1, listed.get(0).versions().size());
        assertEquals(0, listed.get(1).versions().size());
        verify(versions, never()).findByDocumentIdOrderByVersionNumberDesc(any());
    }

    @Test
    void updateAllowsApprovedDocBlocksArchivedAndBlocksPublishedToRestricted() {
        UUID approvedId = UUID.randomUUID();
        KnowledgeDocument approved = KnowledgeDocument.builder()
                .id(approvedId).title("Farmer SOP").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.APPROVED).sensitivity(KnowledgeSensitivity.INTERNAL)
                .allowExternalProcessing(false).language(KnowledgeLanguage.VI)
                .allowedRoles(new LinkedHashSet<>(Set.of(RoleName.FARMER))).createdBy("a@b.c").build();
        when(documents.findById(approvedId)).thenReturn(Optional.of(approved));

        var updated = service.update(approvedId, new KnowledgeDocumentUpdateRequest(
                "Farmer SOP", null, KnowledgeLanguage.VI, KnowledgeSensitivity.INTERNAL,
                true, Set.of(RoleName.FARMER, RoleName.ADMIN)));
        assertEquals(true, updated.allowExternalProcessing());
        assertEquals(Set.of(RoleName.FARMER, RoleName.ADMIN), updated.allowedRoles());

        UUID publishedId = UUID.randomUUID();
        KnowledgeDocument published = KnowledgeDocument.builder()
                .id(publishedId).title("Public FAQ").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.PUBLISHED).sensitivity(KnowledgeSensitivity.PUBLIC)
                .allowExternalProcessing(true).language(KnowledgeLanguage.VI)
                .allowedRoles(new LinkedHashSet<>()).createdBy("a@b.c").build();
        when(documents.findById(publishedId)).thenReturn(Optional.of(published));

        assertThrows(ConflictException.class, () -> service.update(publishedId, new KnowledgeDocumentUpdateRequest(
                "Public FAQ", null, KnowledgeLanguage.VI, KnowledgeSensitivity.RESTRICTED,
                false, Set.of(RoleName.ADMIN))));

        UUID archivedId = UUID.randomUUID();
        KnowledgeDocument archived = KnowledgeDocument.builder()
                .id(archivedId).title("Old").sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.ARCHIVED).sensitivity(KnowledgeSensitivity.PUBLIC)
                .allowExternalProcessing(true).language(KnowledgeLanguage.VI)
                .allowedRoles(new LinkedHashSet<>()).createdBy("a@b.c").build();
        when(documents.findById(archivedId)).thenReturn(Optional.of(archived));

        assertThrows(ConflictException.class, () -> service.update(archivedId, new KnowledgeDocumentUpdateRequest(
                "Old", null, KnowledgeLanguage.VI, KnowledgeSensitivity.PUBLIC, true, Set.of())));
    }
}
