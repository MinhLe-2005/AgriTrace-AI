package com.example.myfullstackapp.rag.service;

import org.springframework.core.io.Resource;

public record KnowledgeDownload(Resource resource, String filename, String mimeType) {}
