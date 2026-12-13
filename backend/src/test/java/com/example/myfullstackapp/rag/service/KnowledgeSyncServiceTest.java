package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.BlogPost;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeSyncJobStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncJobResponse;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.example.myfullstackapp.rag.storage.StoredDocument;
import com.example.myfullstackapp.rag.storage.ValidatedUpload;
import com.example.myfullstackapp.repository.BlogPostRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class KnowledgeSyncServiceTest {
    @TempDir
    Path tempDir;

    @Test
    void syncCreatesNewDocumentAndSkipsUnchangedChecksum() throws Exception {
        Path kbFile = tempDir.resolve("AgriTrace_AI_Knowledge_Base.txt");
        byte[] content = "AgriTrace knowledge content".getBytes(StandardCharsets.UTF_8);
        Files.write(kbFile, content);
        String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));

        KnowledgeDocumentRepository documents = mock(KnowledgeDocumentRepository.class);
        KnowledgeDocumentVersionRepository versions = mock(KnowledgeDocumentVersionRepository.class);
        DocumentStorageAdapter storage = mock(DocumentStorageAdapter.class);
        KnowledgeIndexingService indexingService = mock(KnowledgeIndexingService.class);

        when(documents.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(versions.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(storage.store(any(), any(), any())).thenReturn(new StoredDocument("k/v/file.txt"));
        when(indexingService.enqueueIndexing(any(), any(), eq(KnowledgeIndexingService.JOB_TYPE_SYNC_REPOSITORY)))
                .thenReturn(new KnowledgeSyncJobResponse(
                        UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                        KnowledgeIndexingService.JOB_TYPE_SYNC_REPOSITORY,
                        KnowledgeSyncJobStatus.PENDING, 0, null, null, null, Instant.now()));

        KnowledgeSyncService syncService = new KnowledgeSyncService(
                documents, versions, storage, indexingService, kbFile.toString());

        // 1. First sync: not found -> creates document and queues job
        when(documents.findBySourceTypeAndTitleIgnoreCase(KnowledgeSourceType.REPOSITORY, "AgriTrace AI Knowledge Base"))
                .thenReturn(Optional.empty());
        var first = syncService.syncRepositorySources(false);
        assertEquals(1, first.checkedFiles());
        assertEquals(1, first.queuedJobs());
        assertEquals(0, first.skippedUnchanged());

        // 2. Second sync with identical SHA-256 already INDEXED -> skipped
        UUID existingId = UUID.randomUUID();
        KnowledgeDocument existing = KnowledgeDocument.builder()
                .id(existingId)
                .title("AgriTrace AI Knowledge Base")
                .sourceType(KnowledgeSourceType.REPOSITORY)
                .status(KnowledgeDocumentStatus.PUBLISHED)
                .sensitivity(KnowledgeSensitivity.PUBLIC)
                .allowExternalProcessing(true)
                .language(KnowledgeLanguage.VI)
                .allowedRoles(new LinkedHashSet<>())
                .createdBy("system-sync@agritrace.local")
                .build();
        KnowledgeDocumentVersion indexedVersion = KnowledgeDocumentVersion.builder()
                .id(UUID.randomUUID())
                .document(existing)
                .versionNumber(1)
                .originalFilename("AgriTrace_AI_Knowledge_Base.txt")
                .storageKey("k/v/file.txt")
                .mimeType("text/plain")
                .byteSize(content.length)
                .sha256(sha)
                .indexingStatus(KnowledgeIndexingStatus.INDEXED)
                .createdBy("system-sync@agritrace.local")
                .build();
        when(documents.findBySourceTypeAndTitleIgnoreCase(KnowledgeSourceType.REPOSITORY, "AgriTrace AI Knowledge Base"))
                .thenReturn(Optional.of(existing));
        when(versions.findByDocumentIdOrderByVersionNumberDesc(existingId))
                .thenReturn(List.of(indexedVersion));

        var second = syncService.syncRepositorySources(false);
        assertEquals(1, second.checkedFiles());
        assertEquals(0, second.queuedJobs());
        assertEquals(1, second.skippedUnchanged());
        verify(indexingService, never()).triggerAsync(any());
    }

    @Test
    void syncSystemSourcesExportsBlogAndStableProductInfoWithoutPricesAndSkipsUnchanged() {
        KnowledgeDocumentRepository documents = mock(KnowledgeDocumentRepository.class);
        KnowledgeDocumentVersionRepository versions = mock(KnowledgeDocumentVersionRepository.class);
        DocumentStorageAdapter storage = mock(DocumentStorageAdapter.class);
        KnowledgeIndexingService indexingService = mock(KnowledgeIndexingService.class);
        BlogPostRepository blogRepo = mock(BlogPostRepository.class);
        ProductRepository productRepo = mock(ProductRepository.class);

        when(documents.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(versions.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(storage.store(any(), any(), any())).thenReturn(new StoredDocument("k/v/system.txt"));
        when(indexingService.enqueueIndexing(any(), any(), eq(KnowledgeIndexingService.JOB_TYPE_SYNC_SYSTEM)))
                .thenReturn(new KnowledgeSyncJobResponse(
                        UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                        KnowledgeIndexingService.JOB_TYPE_SYNC_SYSTEM,
                        KnowledgeSyncJobStatus.PENDING, 0, null, null, null, Instant.now()));

        BlogPost blog = BlogPost.builder()
                .id("blog-1")
                .title("Cách bảo quản dâu tây Đà Lạt")
                .slug("bao-quan-dau-tay")
                .category("guide")
                .categoryLabel("Cẩm nang")
                .author("AgriTrace")
                .excerpt("Giữ lạnh 2-4 độ C")
                .content("Không rửa dâu tây trước khi cho vào ngăn mát.")
                .active(true)
                .build();
        Product product = Product.builder()
                .id("prod-1")
                .name("Dâu tây Nhật Đà Lạt")
                .price(999999L)
                .oldPrice(1200000L)
                .stockLeft(777)
                .unit("hộp")
                .origin("Đà Lạt, Lâm Đồng")
                .farm("Nông trại Cầu Đất")
                .cert("VietGAP")
                .cultivation("Thủy canh nhà kính")
                .temperature("2-4 độ C")
                .description("Dâu tây ngọt thanh, thu hoạch sáng sớm.")
                .active(true)
                .build();

        when(blogRepo.findByActiveTrueOrderByCreatedAtDesc()).thenReturn(List.of(blog));
        when(productRepo.findByActiveTrue()).thenReturn(List.of(product));
        when(documents.findBySourceTypeAndTitleIgnoreCase(eq(KnowledgeSourceType.SYSTEM), any()))
                .thenReturn(Optional.empty());

        KnowledgeSyncService syncService = new KnowledgeSyncService(
                documents, versions, storage, indexingService, blogRepo, productRepo, "");

        var first = syncService.syncSystemSources(false);
        assertEquals(2, first.checkedFiles());
        assertEquals(2, first.queuedJobs());
        assertEquals(0, first.skippedUnchanged());

        ArgumentCaptor<ValidatedUpload> uploadCaptor = ArgumentCaptor.forClass(ValidatedUpload.class);
        verify(storage, times(2)).store(any(), any(), uploadCaptor.capture());
        ValidatedUpload blogUpload = uploadCaptor.getAllValues().get(0);
        ValidatedUpload productUpload = uploadCaptor.getAllValues().get(1);

        String productText = new String(productUpload.bytes(), StandardCharsets.UTF_8);
        assertTrue(productText.contains("Dâu tây Nhật Đà Lạt"));
        assertTrue(productText.contains("VietGAP"));
        assertTrue(productText.contains("Thủy canh nhà kính"));
        assertFalse(productText.contains("999999"), "Dynamic price must not be embedded in RAG snapshot");
        assertFalse(productText.contains("777"), "Dynamic stock must not be embedded in RAG snapshot");

        // Second run with same SHA-256 already INDEXED -> skipped
        UUID blogDocId = UUID.randomUUID();
        UUID prodDocId = UUID.randomUUID();
        KnowledgeDocument blogDoc = KnowledgeDocument.builder().id(blogDocId).title(KnowledgeSyncService.BLOG_SYSTEM_TITLE).build();
        KnowledgeDocument prodDoc = KnowledgeDocument.builder().id(prodDocId).title(KnowledgeSyncService.PRODUCT_SYSTEM_TITLE).build();

        when(documents.findBySourceTypeAndTitleIgnoreCase(KnowledgeSourceType.SYSTEM, KnowledgeSyncService.BLOG_SYSTEM_TITLE))
                .thenReturn(Optional.of(blogDoc));
        when(documents.findBySourceTypeAndTitleIgnoreCase(KnowledgeSourceType.SYSTEM, KnowledgeSyncService.PRODUCT_SYSTEM_TITLE))
                .thenReturn(Optional.of(prodDoc));
        when(versions.findByDocumentIdOrderByVersionNumberDesc(blogDocId))
                .thenReturn(List.of(KnowledgeDocumentVersion.builder()
                        .sha256(blogUpload.sha256())
                        .indexingStatus(KnowledgeIndexingStatus.INDEXED)
                        .build()));
        when(versions.findByDocumentIdOrderByVersionNumberDesc(prodDocId))
                .thenReturn(List.of(KnowledgeDocumentVersion.builder()
                        .sha256(productUpload.sha256())
                        .indexingStatus(KnowledgeIndexingStatus.INDEXED)
                        .build()));

        var second = syncService.syncSystemSources(false);
        assertEquals(2, second.checkedFiles());
        assertEquals(0, second.queuedJobs());
        assertEquals(2, second.skippedUnchanged());

        // Archived document must remain skipped even if content changes
        blogDoc.setStatus(KnowledgeDocumentStatus.ARCHIVED);
        prodDoc.setStatus(KnowledgeDocumentStatus.ARCHIVED);
        var third = syncService.syncSystemSources(false);
        assertEquals(2, third.checkedFiles());
        assertEquals(0, third.queuedJobs());
        assertEquals(2, third.skippedUnchanged());
    }
}
