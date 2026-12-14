package com.example.myfullstackapp.rag.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.UUID;

@Component
public class LocalDocumentStorageAdapter implements DocumentStorageAdapter {
    private final Path root;

    public LocalDocumentStorageAdapter(@Value("${app.rag.storage-root:./data/rag-documents}") String root) {
        this.root = Path.of(root).toAbsolutePath().normalize();
    }

    @Override
    public StoredDocument store(UUID documentId, UUID versionId, ValidatedUpload upload) {
        String storageKey = documentId + "/" + versionId + "/" + upload.safeFilename();
        Path target = resolve(storageKey);
        try {
            Files.createDirectories(target.getParent());
            Path temporary = Files.createTempFile(target.getParent(), ".upload-", ".tmp");
            try {
                Files.write(temporary, upload.bytes());
                try {
                    Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE);
                } catch (AtomicMoveNotSupportedException exception) {
                    Files.move(temporary, target, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temporary);
            }
            return new StoredDocument(storageKey);
        } catch (IOException exception) {
            throw new UncheckedIOException("Không thể lưu tệp tri thức", exception);
        }
    }

    @Override
    public Resource load(String storageKey) {
        Path target = resolve(storageKey);
        if (!Files.isRegularFile(target)) {
            throw new IllegalArgumentException("Tệp tri thức không còn tồn tại trong kho lưu trữ");
        }
        try {
            return new UrlResource(target.toUri());
        } catch (java.net.MalformedURLException exception) {
            throw new IllegalArgumentException("Đường dẫn tệp tri thức không hợp lệ", exception);
        }
    }

    @Override
    public void delete(String storageKey) {
        try {
            Files.deleteIfExists(resolve(storageKey));
        } catch (IOException exception) {
            throw new UncheckedIOException("Không thể xóa tệp tri thức", exception);
        }
    }

    private Path resolve(String storageKey) {
        Path resolved = root.resolve(storageKey).normalize();
        if (!resolved.startsWith(root)) {
            throw new IllegalArgumentException("Đường dẫn lưu trữ vượt ra ngoài thư mục cho phép");
        }
        return resolved;
    }
}
