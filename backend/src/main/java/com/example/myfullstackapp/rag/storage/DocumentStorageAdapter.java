package com.example.myfullstackapp.rag.storage;

import org.springframework.core.io.Resource;

import java.util.UUID;

public interface DocumentStorageAdapter {
    StoredDocument store(UUID documentId, UUID versionId, ValidatedUpload upload);

    Resource load(String storageKey);

    void delete(String storageKey);
}
