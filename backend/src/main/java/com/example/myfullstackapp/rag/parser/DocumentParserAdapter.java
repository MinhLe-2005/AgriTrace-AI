package com.example.myfullstackapp.rag.parser;

public interface DocumentParserAdapter {
    ParsedDocument parse(byte[] bytes, String mimeType, String filename);
}
