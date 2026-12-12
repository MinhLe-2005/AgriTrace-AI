package com.example.myfullstackapp.rag.dto;

import java.util.List;

public record KnowledgeSyncSummaryResponse(
        int checkedFiles,
        int queuedJobs,
        int skippedUnchanged,
        List<String> details) {}
