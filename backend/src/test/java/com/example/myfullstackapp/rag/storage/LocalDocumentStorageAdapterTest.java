package com.example.myfullstackapp.rag.storage;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LocalDocumentStorageAdapterTest {
    @TempDir
    Path temporaryDirectory;

    @Test
    void storesLoadsAndDeletesOnlyWithinConfiguredRoot() throws Exception {
        LocalDocumentStorageAdapter storage = new LocalDocumentStorageAdapter(temporaryDirectory.toString());
        byte[] bytes = "knowledge".getBytes(StandardCharsets.UTF_8);
        ValidatedUpload upload = new ValidatedUpload("guide.txt", "text/plain", bytes, "a".repeat(64));

        StoredDocument stored = storage.store(UUID.randomUUID(), UUID.randomUUID(), upload);

        try (var input = storage.load(stored.storageKey()).getInputStream()) {
            assertArrayEquals(bytes, input.readAllBytes());
        }
        assertTrue(storage.load(stored.storageKey()).exists());
        assertThrows(IllegalArgumentException.class, () -> storage.load("../../outside.txt"));

        storage.delete(stored.storageKey());
        assertFalse(temporaryDirectory.resolve(stored.storageKey()).toFile().exists());
    }
}
