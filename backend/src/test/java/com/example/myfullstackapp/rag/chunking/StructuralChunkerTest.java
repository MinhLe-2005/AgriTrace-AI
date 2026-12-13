package com.example.myfullstackapp.rag.chunking;

import com.example.myfullstackapp.rag.parser.ParsedDocument;
import com.example.myfullstackapp.rag.parser.ParsedSection;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class StructuralChunkerTest {
    @Test
    void splitsLongSectionIntoOverlappingChunksPreservingHeadingAndPage() {
        StructuralChunker chunker = new StructuralChunker(120, 30);
        String body = IntStream.range(1, 35)
                .mapToObj(i -> "- Quy định số " + i + ": bảo quản nông sản sạch đúng nhiệt độ kho lạnh FEFO.")
                .collect(Collectors.joining("\n"));
        ParsedDocument doc = new ParsedDocument(
                "v1",
                body,
                List.of(new ParsedSection("Nguyên tắc kho lạnh", 2, body)),
                false);

        List<ChunkCandidate> chunks = chunker.chunk(doc);

        assertTrue(chunks.size() >= 3);
        for (int i = 0; i < chunks.size(); i++) {
            assertEquals(i, chunks.get(i).sequenceNumber());
            assertEquals("Nguyên tắc kho lạnh", chunks.get(i).headingPath());
            assertEquals(2, chunks.get(i).pageNumber());
            assertTrue(chunks.get(i).tokenCount() > 0);
        }
        // Verify overlap between chunk 0 and chunk 1
        String[] lines0 = chunks.get(0).content().split("\n");
        String lastLine0 = lines0[lines0.length - 1];
        assertTrue(chunks.get(1).content().contains(lastLine0));
    }

    @Test
    void returnsEmptyForOcrRequiredDocuments() {
        StructuralChunker chunker = new StructuralChunker();
        ParsedDocument ocrDoc = new ParsedDocument("v1", "", List.of(), true);
        assertEquals(List.of(), chunker.chunk(ocrDoc));
    }
}
