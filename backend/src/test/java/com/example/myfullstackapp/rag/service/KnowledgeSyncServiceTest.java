package com.example.myfullstackapp.rag.service;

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
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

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
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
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
}
