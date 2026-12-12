package com.example.myfullstackapp.rag.chunking;

import com.example.myfullstackapp.rag.parser.ParsedDocument;
import com.example.myfullstackapp.rag.parser.ParsedSection;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

@Component
public class StructuralChunker {
    public static final int DEFAULT_TARGET_TOKENS = 580;
    public static final int DEFAULT_OVERLAP_TOKENS = 100;

    private final int maxTokens;
    private final int overlapTokens;

    public StructuralChunker() {
        this(DEFAULT_TARGET_TOKENS, DEFAULT_OVERLAP_TOKENS);
    }

    public StructuralChunker(int maxTokens, int overlapTokens) {
        if (maxTokens < 50) throw new IllegalArgumentException("maxTokens must be >= 50");
        if (overlapTokens < 0 || overlapTokens >= maxTokens) {
            throw new IllegalArgumentException("overlapTokens must be in [0, maxTokens)");
        }
        this.maxTokens = maxTokens;
        this.overlapTokens = overlapTokens;
    }

    public List<ChunkCandidate> chunk(ParsedDocument document) {
        if (document == null || document.ocrRequired() || document.sections().isEmpty()) {
            return List.of();
        }
        List<ChunkCandidate> results = new ArrayList<>();
        int sequence = 0;
        for (ParsedSection section : document.sections()) {
            String sectionText = section.text() == null ? "" : section.text().trim();
            if (sectionText.isEmpty()) continue;

            List<String> units = splitIntoUnits(sectionText);
            List<String> currentUnits = new ArrayList<>();
            int currentTokens = 0;

            for (String unit : units) {
                int unitTokens = estimateTokens(unit);
                if (currentTokens > 0 && currentTokens + unitTokens > maxTokens) {
                    String content = String.join("\n", currentUnits).trim();
                    if (!content.isEmpty()) {
                        results.add(new ChunkCandidate(
                                sequence++,
                                section.headingPath(),
                                section.pageNumber(),
                                content,
                                estimateTokens(content)));
                    }
                    currentUnits = retainOverlapUnits(currentUnits);
                    currentTokens = currentUnits.stream().mapToInt(StructuralChunker::estimateTokens).sum();
                }

                if (unitTokens > maxTokens) {
                    for (String slice : splitLongUnitByWords(unit)) {
                        if (!currentUnits.isEmpty()) {
                            String flushed = String.join("\n", currentUnits).trim();
                            if (!flushed.isEmpty()) {
                                results.add(new ChunkCandidate(
                                        sequence++,
                                        section.headingPath(),
                                        section.pageNumber(),
                                        flushed,
                                        estimateTokens(flushed)));
                            }
                            currentUnits = new ArrayList<>();
                            currentTokens = 0;
                        }
                        results.add(new ChunkCandidate(
                                sequence++,
                                section.headingPath(),
                                section.pageNumber(),
                                slice,
                                estimateTokens(slice)));
                    }
                } else {
                    currentUnits.add(unit);
                    currentTokens += unitTokens;
                }
            }

            if (!currentUnits.isEmpty()) {
                String content = String.join("\n", currentUnits).trim();
                if (!content.isEmpty()) {
                    results.add(new ChunkCandidate(
                            sequence++,
                            section.headingPath(),
                            section.pageNumber(),
                            content,
                            estimateTokens(content)));
                }
            }
        }
        return results;
    }

    public static int estimateTokens(String text) {
        if (text == null || text.isBlank()) return 0;
        String[] words = text.trim().split("\\s+");
        return Math.max(1, (int) Math.ceil(words.length * 1.35));
    }

    private List<String> splitIntoUnits(String sectionText) {
        List<String> units = new ArrayList<>();
        for (String line : sectionText.split("\n")) {
            String trimmed = line.trim();
            if (!trimmed.isEmpty()) {
                units.add(trimmed);
            }
        }
        return units;
    }

    private List<String> retainOverlapUnits(List<String> units) {
        if (overlapTokens == 0 || units.isEmpty()) {
            return new ArrayList<>();
        }
        List<String> overlap = new ArrayList<>();
        int tokens = 0;
        for (int i = units.size() - 1; i >= 0; i--) {
            String candidate = units.get(i);
            int candidateTokens = estimateTokens(candidate);
            if (tokens + candidateTokens > overlapTokens && !overlap.isEmpty()) {
                break;
            }
            overlap.add(0, candidate);
            tokens += candidateTokens;
            if (tokens >= overlapTokens) {
                break;
            }
        }
        return overlap;
    }

    private List<String> splitLongUnitByWords(String unit) {
        String[] words = unit.trim().split("\\s+");
        int wordsPerChunk = Math.max(20, (int) Math.floor(maxTokens / 1.35));
        int overlapWords = Math.max(0, Math.min(wordsPerChunk - 1, (int) Math.floor(overlapTokens / 1.35)));
        List<String> slices = new ArrayList<>();
        int start = 0;
        while (start < words.length) {
            int end = Math.min(words.length, start + wordsPerChunk);
            StringBuilder sb = new StringBuilder();
            for (int i = start; i < end; i++) {
                if (i > start) sb.append(' ');
                sb.append(words[i]);
            }
            slices.add(sb.toString());
            if (end == words.length) break;
            start = Math.max(start + 1, end - overlapWords);
        }
        return slices;
    }
}
