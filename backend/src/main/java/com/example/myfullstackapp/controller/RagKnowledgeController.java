package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.service.RagKnowledgeService;
import com.example.myfullstackapp.service.RagKnowledgeService.*;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Hybrid RAG Knowledge endpoints backed by PostgreSQL pgvector (768-dim cosine similarity)
 * and Vietnamese keyword fallback.
 */
@RestController
@RequestMapping("/api/v1/rag")
@RequiredArgsConstructor
public class RagKnowledgeController {

    private final RagKnowledgeService ragKnowledgeService;

    public record SearchRequest(String query, List<Double> embedding, Integer topK) {}

    public record CreateDocRequest(String title, String content, String url, String sourceType) {}

    public record SaveEmbeddingsRequest(List<RagEmbeddingUpdate> items) {}

    @GetMapping("/stats")
    public ApiResponse<RagStats> stats() {
        return ApiResponse.ok("Thống kê kho tri thức RAG", ragKnowledgeService.stats());
    }

    @PostMapping("/search")
    public ApiResponse<List<RagSearchMatch>> search(@RequestBody SearchRequest request) {
        String query = request != null && request.query() != null ? request.query() : "";
        List<Double> embedding = request != null ? request.embedding() : null;
        int topK = request != null && request.topK() != null ? request.topK() : 5;
        return ApiResponse.ok("Truy xuất tri thức RAG thành công", ragKnowledgeService.search(query, embedding, topK));
    }

    @GetMapping("/pending-embeddings")
    public ApiResponse<List<RagPendingEmbedding>> pendingEmbeddings(@RequestParam(defaultValue = "20") int limit) {
        return ApiResponse.ok("Danh sách tài liệu chờ tạo vector", ragKnowledgeService.listPendingEmbeddings(limit));
    }

    @PostMapping("/embeddings")
    public ApiResponse<Map<String, Integer>> saveEmbeddings(@RequestBody SaveEmbeddingsRequest request) {
        int updated = ragKnowledgeService.saveEmbeddings(request != null ? request.items() : List.of());
        return ApiResponse.ok("Đã lưu vector embedding vào pgvector", Map.of("updated", updated));
    }

    @GetMapping("/documents")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<List<RagDocumentView>> listDocuments() {
        return ApiResponse.ok("Danh sách kho tri thức RAG", ragKnowledgeService.listAllDocuments());
    }

    @PostMapping("/documents")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<RagDocumentView> createDocument(@RequestBody CreateDocRequest request) {
        RagDocumentView created = ragKnowledgeService.createOrUpdateAdminDocument(
                request != null ? request.title() : null,
                request != null ? request.content() : null,
                request != null ? request.url() : null,
                request != null ? request.sourceType() : "ADMIN_FAQ"
        );
        return ApiResponse.ok("Đã lưu tài liệu tri thức RAG", created);
    }

    @DeleteMapping("/documents/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Void> deleteDocument(@PathVariable String id) {
        ragKnowledgeService.deleteDocument(id);
        return ApiResponse.ok("Đã xóa tài liệu RAG", null);
    }

    @PostMapping("/sync")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Map<String, Object>> syncAll() {
        int synced = ragKnowledgeService.syncAllSources();
        return ApiResponse.ok("Đã đồng bộ nguồn tri thức RAG", Map.of("synced", synced, "stats", ragKnowledgeService.stats()));
    }
}
