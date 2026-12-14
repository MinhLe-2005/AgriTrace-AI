package com.example.myfullstackapp.rag.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipInputStream;

@Component
public class KnowledgeUploadValidator {
    private static final Set<String> ALLOWED_EXTENSIONS = Set.of("pdf", "docx", "txt");
    private final long maxUploadBytes;

    public KnowledgeUploadValidator(
            @Value("${app.rag.max-upload-bytes:6291456}") long maxUploadBytes) {
        this.maxUploadBytes = maxUploadBytes;
    }

    public ValidatedUpload validate(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn tệp PDF, DOCX hoặc TXT");
        }
        if (file.getSize() > maxUploadBytes) {
            throw new IllegalArgumentException("Tệp vượt quá giới hạn 6 MB");
        }

        String safeFilename = safeFilename(file.getOriginalFilename());
        String extension = extensionOf(safeFilename);
        if (!ALLOWED_EXTENSIONS.contains(extension)) {
            throw new IllegalArgumentException("Chỉ hỗ trợ tệp PDF, DOCX hoặc TXT");
        }

        try {
            byte[] bytes = file.getBytes();
            String mimeType = switch (extension) {
                case "pdf" -> validatePdf(bytes);
                case "docx" -> validateDocx(bytes);
                case "txt" -> validateText(bytes);
                default -> throw new IllegalArgumentException("Định dạng tệp không được hỗ trợ");
            };
            return new ValidatedUpload(safeFilename, mimeType, bytes, sha256(bytes));
        } catch (IOException exception) {
            throw new UncheckedIOException("Không thể đọc tệp tải lên", exception);
        }
    }

    private static String safeFilename(String originalFilename) {
        String original = originalFilename == null ? "" : originalFilename.trim();
        Path fileName = Path.of(original.isBlank() ? "document" : original).getFileName();
        if (fileName == null) {
            throw new IllegalArgumentException("Tên tệp không hợp lệ");
        }
        String leaf = fileName.toString();
        String cleaned = leaf.replaceAll("[^\\p{L}\\p{N}._ -]", "_")
                .replaceAll("\\s+", " ")
                .trim();
        if (cleaned.isBlank() || cleaned.equals(".") || cleaned.equals("..")) {
            throw new IllegalArgumentException("Tên tệp không hợp lệ");
        }
        return cleaned.length() <= 255 ? cleaned : cleaned.substring(cleaned.length() - 255);
    }

    private static String extensionOf(String filename) {
        int dot = filename.lastIndexOf('.');
        return dot < 0 ? "" : filename.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String validatePdf(byte[] bytes) {
        byte[] signature = "%PDF-".getBytes(StandardCharsets.US_ASCII);
        if (bytes.length < signature.length) {
            throw new IllegalArgumentException("Tệp PDF không hợp lệ");
        }
        for (int index = 0; index < signature.length; index++) {
            if (bytes[index] != signature[index]) {
                throw new IllegalArgumentException("Nội dung tệp không khớp định dạng PDF");
            }
        }
        return "application/pdf";
    }

    private static String validateDocx(byte[] bytes) throws IOException {
        if (bytes.length < 4 || bytes[0] != 'P' || bytes[1] != 'K') {
            throw new IllegalArgumentException("Nội dung tệp không khớp định dạng DOCX");
        }
        boolean hasContentTypes = false;
        boolean hasDocument = false;
        int entryCount = 0;
        try (ZipInputStream zip = new ZipInputStream(new java.io.ByteArrayInputStream(bytes))) {
            java.util.zip.ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null && entryCount++ < 5000) {
                String name = entry.getName();
                String normalized = name.toLowerCase(Locale.ROOT);
                if (normalized.equals("word/vbaproject.bin")
                        || normalized.equals("word/vbadata.xml")
                        || normalized.endsWith(".bin") && normalized.contains("vba")) {
                    throw new IllegalArgumentException("Không hỗ trợ tệp DOCX chứa macro");
                }
                hasContentTypes |= "[Content_Types].xml".equals(name);
                hasDocument |= "word/document.xml".equals(name);
            }
        }
        if (!hasContentTypes || !hasDocument) {
            throw new IllegalArgumentException("Tệp DOCX thiếu cấu trúc tài liệu Word bắt buộc");
        }
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    }

    private static String validateText(byte[] bytes) {
        if (bytes.length == 0) throw new IllegalArgumentException("Tệp TXT không được để trống");
        try {
            String content = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes))
                    .toString();
            if (content.indexOf('\0') >= 0) {
                throw new IllegalArgumentException("Tệp TXT chứa dữ liệu nhị phân");
            }
        } catch (CharacterCodingException exception) {
            throw new IllegalArgumentException("Tệp TXT phải sử dụng mã hóa UTF-8");
        }
        return "text/plain";
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 không khả dụng", exception);
        }
    }
}
