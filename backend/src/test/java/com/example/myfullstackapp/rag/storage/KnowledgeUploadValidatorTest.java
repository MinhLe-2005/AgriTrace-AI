package com.example.myfullstackapp.rag.storage;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class KnowledgeUploadValidatorTest {
    private final KnowledgeUploadValidator validator = new KnowledgeUploadValidator(1024);

    @Test
    void acceptsUtf8TextAndCalculatesChecksum() {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "../Hướng dẫn truy xuất.txt",
                "application/octet-stream",
                "Nội dung công khai".getBytes(StandardCharsets.UTF_8));

        ValidatedUpload upload = validator.validate(file);

        assertEquals("Hướng dẫn truy xuất.txt", upload.safeFilename());
        assertEquals("text/plain", upload.mimeType());
        assertEquals(64, upload.sha256().length());
    }

    @Test
    void rejectsExtensionAndContentMismatch() {
        MockMultipartFile fakePdf = new MockMultipartFile(
                "file", "policy.pdf", "application/pdf", "not a pdf".getBytes(StandardCharsets.UTF_8));

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class, () -> validator.validate(fakePdf));

        assertTrue(error.getMessage().contains("không khớp"));
    }

    @Test
    void rejectsOversizedAndBinaryTextFiles() {
        MockMultipartFile oversized = new MockMultipartFile("file", "large.txt", "text/plain", new byte[1025]);
        MockMultipartFile binary = new MockMultipartFile("file", "binary.txt", "text/plain", new byte[] {'a', 0, 'b'});

        assertThrows(IllegalArgumentException.class, () -> validator.validate(oversized));
        assertThrows(IllegalArgumentException.class, () -> validator.validate(binary));
    }

    @Test
    void rejectsRootPathFilenameWithoutNullPointer() {
        MockMultipartFile rootName = new MockMultipartFile(
                "file", "/", "text/plain", "hello".getBytes(StandardCharsets.UTF_8));

        assertThrows(IllegalArgumentException.class, () -> validator.validate(rootName));
    }

    @Test
    void acceptsValidDocxAndRejectsMacroEnabledDocx() throws IOException {
        byte[] cleanDocx = buildZip(
                "[Content_Types].xml", "<Types/>",
                "word/document.xml", "<w:document/>");
        MockMultipartFile validFile = new MockMultipartFile("file", "policy.docx", "application/octet-stream", cleanDocx);

        ValidatedUpload validated = validator.validate(validFile);
        assertEquals("application/vnd.openxmlformats-officedocument.wordprocessingml.document", validated.mimeType());

        byte[] macroDocx = buildZip(
                "[Content_Types].xml", "<Types/>",
                "word/document.xml", "<w:document/>",
                "word/vbaProject.bin", "macro-payload");
        MockMultipartFile macroFile = new MockMultipartFile("file", "macro.docx", "application/octet-stream", macroDocx);

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class, () -> validator.validate(macroFile));
        assertTrue(error.getMessage().contains("macro"));
    }

    private static byte[] buildZip(String... entries) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (int i = 0; i < entries.length; i += 2) {
                zip.putNextEntry(new ZipEntry(entries[i]));
                zip.write(entries[i + 1].getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return out.toByteArray();
    }
}
