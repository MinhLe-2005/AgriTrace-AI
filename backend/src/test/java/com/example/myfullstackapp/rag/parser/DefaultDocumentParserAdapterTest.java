package com.example.myfullstackapp.rag.parser;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DefaultDocumentParserAdapterTest {
    private static final String DOCX_MIME =
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    private final DefaultDocumentParserAdapter parser = new DefaultDocumentParserAdapter();

    @Test
    void parsesStructuredVietnameseTextWithHeadings() {
        String txt = """
                1. GIỚI THIỆU CHUNG
                AgriTrace AI quản lý chuỗi cung ứng nông sản sạch.

                2. QUY TRÌNH KHO LẠNH
                Nhiệt độ kho lạnh duy trì 4°C - 8°C theo nguyên tắc FEFO.
                """;

        ParsedDocument parsed = parser.parse(txt.getBytes(StandardCharsets.UTF_8), "text/plain", "kb.txt");

        assertFalse(parsed.ocrRequired());
        assertEquals(2, parsed.sections().size());
        assertTrue(parsed.sections().get(0).headingPath().contains("GIỚI THIỆU"));
        assertTrue(parsed.sections().get(1).text().contains("FEFO"));
    }

    @Test
    void parsesPdfTextAndFlagsBlankPdfAsOcrRequired() throws IOException {
        byte[] textPdf = createPdf("AgriTrace VietGAP certification guide");
        ParsedDocument parsedText = parser.parse(textPdf, "application/pdf", "guide.pdf");
        assertFalse(parsedText.ocrRequired());
        assertTrue(parsedText.fullText().contains("AgriTrace VietGAP"));
        assertEquals(1, parsedText.sections().get(0).pageNumber());

        byte[] blankPdf = createPdf(null);
        ParsedDocument parsedBlank = parser.parse(blankPdf, "application/pdf", "scan.pdf");
        assertTrue(parsedBlank.ocrRequired());
    }

    @Test
    void parsesDocxHeadingsParagraphsTablesAndBlocksXxe() throws IOException {
        String xml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                  <w:body>
                    <w:p>
                      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
                      <w:r><w:t>Chính sách kho lạnh</w:t></w:r>
                    </w:p>
                    <w:p>
                      <w:r><w:t>Áp dụng FEFO cho tất cả lô thu hoạch.</w:t></w:r>
                    </w:p>
                    <w:tbl>
                      <w:tr>
                        <w:tc><w:p><w:r><w:t>Sản phẩm</w:t></w:r></w:p></w:tc>
                        <w:tc><w:p><w:r><w:t>Nhiệt độ</w:t></w:r></w:p></w:tc>
                      </w:tr>
                      <w:tr>
                        <w:tc><w:p><w:r><w:t>Dâu tây</w:t></w:r></w:p></w:tc>
                        <w:tc><w:p><w:r><w:t>2-5C</w:t></w:r></w:p></w:tc>
                      </w:tr>
                    </w:tbl>
                  </w:body>
                </w:document>
                """;
        byte[] docx = zipDocx(xml);

        ParsedDocument parsed = parser.parse(docx, DOCX_MIME, "policy.docx");
        assertFalse(parsed.ocrRequired());
        assertEquals(1, parsed.sections().size());
        assertEquals("Chính sách kho lạnh", parsed.sections().get(0).headingPath());
        assertTrue(parsed.fullText().contains("| Dâu tây | 2-5C |"));

        String xxeXml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
                <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                  <w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body>
                </w:document>
                """;
        byte[] xxeDocx = zipDocx(xxeXml);
        assertThrows(IllegalArgumentException.class, () -> parser.parse(xxeDocx, DOCX_MIME, "xxe.docx"));
    }

    private static byte[] createPdf(String text) throws IOException {
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            doc.addPage(page);
            if (text != null) {
                try (PDPageContentStream stream = new PDPageContentStream(doc, page)) {
                    stream.beginText();
                    stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                    stream.newLineAtOffset(50, 700);
                    stream.showText(text);
                    stream.endText();
                }
            }
            doc.save(out);
            return out.toByteArray();
        }
    }

    private static byte[] zipDocx(String documentXml) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.putNextEntry(new ZipEntry("[Content_Types].xml"));
            zip.write("<Types/>".getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
            zip.putNextEntry(new ZipEntry("word/document.xml"));
            zip.write(documentXml.getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        return out.toByteArray();
    }
}
