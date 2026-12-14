package com.example.myfullstackapp.rag.parser;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@Component
public class DefaultDocumentParserAdapter implements DocumentParserAdapter {
    public static final String PARSER_VERSION = "v1-pdfbox-xml-utf8";
    private static final String DOCX_MIME =
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    private static final Pattern NUMBERED_HEADING = Pattern.compile("^\\d+(?:\\.\\d+)*\\.?\\s+\\S.*");
    private static final int MAX_ZIP_ENTRIES = 5000;
    private static final int MAX_XML_BYTES = 16 * 1024 * 1024;

    @Override
    public ParsedDocument parse(byte[] bytes, String mimeType, String filename) {
        if (bytes == null || bytes.length == 0) {
            throw new IllegalArgumentException("Nội dung tệp rỗng, không thể trích xuất");
        }
        String normalizedMime = mimeType == null ? "" : mimeType.toLowerCase(Locale.ROOT).trim();
        return switch (normalizedMime) {
            case "text/plain" -> parseText(bytes, filename);
            case "application/pdf" -> parsePdf(bytes, filename);
            case DOCX_MIME -> parseDocx(bytes, filename);
            default -> throw new IllegalArgumentException("Định dạng MIME không được hỗ trợ để trích xuất: " + mimeType);
        };
    }

    private ParsedDocument parseText(byte[] bytes, String filename) {
        String raw = new String(bytes, StandardCharsets.UTF_8)
                .replace("\r\n", "\n")
                .replace("\r", "\n")
                .trim();
        if (raw.isBlank()) {
            return new ParsedDocument(PARSER_VERSION, "", List.of(), true);
        }
        List<ParsedSection> sections = splitStructuredText(raw, null, filename);
        return new ParsedDocument(PARSER_VERSION, raw, sections, false);
    }

    private ParsedDocument parsePdf(byte[] bytes, String filename) {
        try (PDDocument pdf = Loader.loadPDF(bytes)) {
            int pageCount = pdf.getNumberOfPages();
            if (pageCount == 0) {
                return new ParsedDocument(PARSER_VERSION, "", List.of(), true);
            }
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            List<ParsedSection> sections = new ArrayList<>();
            StringBuilder full = new StringBuilder();
            for (int page = 1; page <= pageCount; page++) {
                stripper.setStartPage(page);
                stripper.setEndPage(page);
                String pageText = stripper.getText(pdf)
                        .replace("\r\n", "\n")
                        .replace("\r", "\n")
                        .trim();
                if (!pageText.isBlank()) {
                    if (!full.isEmpty()) full.append("\n\n");
                    full.append(pageText);
                    sections.addAll(splitStructuredText(pageText, page, filename));
                }
            }
            String fullText = full.toString().trim();
            boolean ocrRequired = fullText.replaceAll("\\s+", "").isEmpty();
            return new ParsedDocument(PARSER_VERSION, fullText, sections, ocrRequired);
        } catch (IOException exception) {
            throw new UncheckedIOException("Không thể đọc nội dung tệp PDF", exception);
        }
    }

    private ParsedDocument parseDocx(byte[] bytes, String filename) {
        byte[] documentXml = extractDocumentXml(bytes);
        if (documentXml == null) {
            throw new IllegalArgumentException("Tệp DOCX thiếu word/document.xml");
        }
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            factory.setXIncludeAware(false);
            factory.setExpandEntityReferences(false);
            factory.setNamespaceAware(true);

            Document xmlDoc = factory.newDocumentBuilder().parse(new ByteArrayInputStream(documentXml));
            NodeList bodies = xmlDoc.getElementsByTagNameNS("*", "body");
            if (bodies.getLength() == 0) {
                return new ParsedDocument(PARSER_VERSION, "", List.of(), true);
            }

            Node body = bodies.item(0);
            List<ParsedSection> sections = new ArrayList<>();
            StringBuilder full = new StringBuilder();
            String currentHeading = filename != null ? filename : "Document";
            StringBuilder buffer = new StringBuilder();

            NodeList children = body.getChildNodes();
            for (int i = 0; i < children.getLength(); i++) {
                Node node = children.item(i);
                if (node.getNodeType() != Node.ELEMENT_NODE) continue;
                String local = localNameOf(node);
                if ("p".equals(local)) {
                    String text = extractParagraphText((Element) node).trim();
                    if (text.isEmpty()) continue;
                    if (isWordHeading((Element) node)) {
                        flushSection(sections, currentHeading, null, buffer);
                        currentHeading = truncateHeading(text);
                        appendLine(full, "## " + text);
                    } else {
                        appendLine(buffer, text);
                        appendLine(full, text);
                    }
                } else if ("tbl".equals(local)) {
                    String tableText = extractTableText((Element) node);
                    if (!tableText.isBlank()) {
                        appendLine(buffer, tableText);
                        appendLine(full, tableText);
                    }
                }
            }
            flushSection(sections, currentHeading, null, buffer);
            String fullText = full.toString().trim();
            boolean ocrRequired = fullText.replaceAll("\\s+", "").isEmpty();
            return new ParsedDocument(PARSER_VERSION, fullText, sections, ocrRequired);
        } catch (IllegalArgumentException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new IllegalArgumentException("Không thể phân tích cấu trúc XML của tệp DOCX: " + exception.getMessage(), exception);
        }
    }

    private static byte[] extractDocumentXml(byte[] bytes) {
        int entryCount = 0;
        byte[] documentXml = null;
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null && entryCount++ < MAX_ZIP_ENTRIES) {
                String name = entry.getName();
                String lower = name.toLowerCase(Locale.ROOT);
                if (lower.equals("word/vbaproject.bin")
                        || lower.equals("word/vbadata.xml")
                        || (lower.endsWith(".bin") && lower.contains("vba"))) {
                    throw new IllegalArgumentException("Không hỗ trợ tệp DOCX chứa macro");
                }
                if ("word/document.xml".equals(name)) {
                    byte[] content = zip.readNBytes(MAX_XML_BYTES + 1);
                    if (content.length > MAX_XML_BYTES) {
                        throw new IllegalArgumentException("Nội dung XML của tệp DOCX vượt quá giới hạn an toàn");
                    }
                    documentXml = content;
                }
            }
        } catch (IOException exception) {
            throw new UncheckedIOException("Không thể giải nén tệp DOCX", exception);
        }
        return documentXml;
    }

    private static List<ParsedSection> splitStructuredText(String text, Integer pageNumber, String fallbackHeading) {
        List<ParsedSection> sections = new ArrayList<>();
        String currentHeading = fallbackHeading != null && !fallbackHeading.isBlank() ? fallbackHeading : "Document";
        StringBuilder buffer = new StringBuilder();
        for (String rawLine : text.split("\n")) {
            String line = rawLine.trim();
            if (line.isEmpty()) {
                if (!buffer.isEmpty() && buffer.charAt(buffer.length() - 1) != '\n') {
                    buffer.append('\n');
                }
                continue;
            }
            if (isHeadingLine(line)) {
                flushSection(sections, currentHeading, pageNumber, buffer);
                currentHeading = truncateHeading(line.replaceFirst("^#+\\s*", ""));
                appendLine(buffer, line);
            } else {
                appendLine(buffer, line);
            }
        }
        flushSection(sections, currentHeading, pageNumber, buffer);
        return sections;
    }

    private static boolean isHeadingLine(String line) {
        if (line.startsWith("#")) return true;
        if (line.length() <= 100 && NUMBERED_HEADING.matcher(line).matches()) {
            String withoutNumber = line.replaceFirst("^\\d+(?:\\.\\d+)*\\.?\\s+", "");
            boolean mostlyUpper = withoutNumber.equals(withoutNumber.toUpperCase(Locale.ROOT))
                    && withoutNumber.chars().anyMatch(Character::isLetter);
            return mostlyUpper;
        }
        return false;
    }

    private static boolean isWordHeading(Element paragraph) {
        NodeList styles = paragraph.getElementsByTagNameNS("*", "pStyle");
        for (int i = 0; i < styles.getLength(); i++) {
            Node styleNode = styles.item(i);
            if (styleNode instanceof Element element) {
                String val = element.getAttributeNS("*", "val");
                if (val == null || val.isBlank()) val = element.getAttribute("w:val");
                if (val != null) {
                    String lower = val.toLowerCase(Locale.ROOT);
                    if (lower.startsWith("heading") || lower.equals("title") || lower.equals("subtitle")) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    private static String extractParagraphText(Element paragraph) {
        StringBuilder sb = new StringBuilder();
        NodeList texts = paragraph.getElementsByTagNameNS("*", "t");
        for (int i = 0; i < texts.getLength(); i++) {
            String chunk = texts.item(i).getTextContent();
            if (chunk != null) sb.append(chunk);
        }
        return sb.toString();
    }

    private static String extractTableText(Element table) {
        StringBuilder tableOut = new StringBuilder();
        NodeList rows = table.getElementsByTagNameNS("*", "tr");
        for (int r = 0; r < rows.getLength(); r++) {
            Node rowNode = rows.item(r);
            if (!(rowNode instanceof Element rowEl)) continue;
            NodeList cells = rowEl.getElementsByTagNameNS("*", "tc");
            List<String> values = new ArrayList<>();
            for (int c = 0; c < cells.getLength(); c++) {
                Node cellNode = cells.item(c);
                if (!(cellNode instanceof Element cellEl)) continue;
                String cellText = extractParagraphText(cellEl).replaceAll("\\s+", " ").trim();
                values.add(cellText);
            }
            if (values.stream().anyMatch(v -> !v.isEmpty())) {
                appendLine(tableOut, "| " + String.join(" | ", values) + " |");
            }
        }
        return tableOut.toString();
    }

    private static void flushSection(
            List<ParsedSection> sections, String heading, Integer pageNumber, StringBuilder buffer) {
        String content = buffer.toString().trim();
        if (!content.isEmpty()) {
            sections.add(new ParsedSection(heading, pageNumber, content));
        }
        buffer.setLength(0);
    }

    private static void appendLine(StringBuilder sb, String line) {
        if (!sb.isEmpty()) sb.append('\n');
        sb.append(line);
    }

    private static String localNameOf(Node node) {
        String local = node.getLocalName();
        return local != null ? local : node.getNodeName();
    }

    private static String truncateHeading(String heading) {
        return heading.length() <= 680 ? heading : heading.substring(0, 680);
    }
}
