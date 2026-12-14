package com.example.myfullstackapp.rag.parser;

import java.util.List;

public record ParsedDocument(
        String parserVersion,
        String fullText,
        List<ParsedSection> sections,
        boolean ocrRequired) {}
