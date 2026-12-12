package com.example.myfullstackapp.rag.storage;

public record ValidatedUpload(
        String safeFilename,
        String mimeType,
        byte[] bytes,
        String sha256) {
    public long byteSize() {
        return bytes.length;
    }
}
