package com.example.myfullstackapp.rag.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.dto.KnowledgeDocumentResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeDocumentUpdateRequest;
import com.example.myfullstackapp.rag.dto.KnowledgePreviewResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeReviewRequest;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncJobResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncSummaryResponse;
import com.example.myfullstackapp.rag.service.KnowledgeDocumentService;
import com.example.myfullstackapp.rag.service.KnowledgeDownload;
import com.example.myfullstackapp.rag.service.KnowledgeIndexingService;
import com.example.myfullstackapp.rag.service.KnowledgeSyncService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/admin/knowledge/documents")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class KnowledgeAdminController {
    private final KnowledgeDocumentService service;
    private final KnowledgeIndexingService indexingService;
    private final KnowledgeSyncService syncService;

    @GetMapping
    public ApiResponse<List<KnowledgeDocumentResponse>> list(
            @RequestParam(required = false) KnowledgeDocumentStatus status) {
        return ApiResponse.ok("Knowledge documents retrieved", service.list(status));
    }

    @GetMapping("/{id}")
    public ApiResponse<KnowledgeDocumentResponse> get(@PathVariable UUID id) {
        return ApiResponse.ok("Knowledge document retrieved", service.get(id));
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<KnowledgeDocumentResponse>> create(
            @RequestParam String title,
            @RequestParam(required = false) String description,
            @RequestParam KnowledgeLanguage language,
            @RequestParam KnowledgeSensitivity sensitivity,
            @RequestParam(required = false) Boolean allowExternalProcessing,
            @RequestParam(required = false) Set<RoleName> allowedRoles,
            @RequestParam MultipartFile file,
            Authentication authentication) {
        KnowledgeDocumentResponse response = service.create(
                title, description, language, sensitivity, allowExternalProcessing, allowedRoles, file, authentication.getName());
        return ResponseEntity.created(URI.create("/api/v1/admin/knowledge/documents/" + response.id()))
                .body(ApiResponse.ok("Knowledge document created", response));
    }

    @PostMapping(path = "/{id}/versions", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<KnowledgeDocumentResponse> addVersion(
            @PathVariable UUID id,
            @RequestParam MultipartFile file,
            Authentication authentication) {
        return ApiResponse.ok(
                "Knowledge document version uploaded",
                service.addVersion(id, file, authentication.getName()));
    }

    @PutMapping("/{id}")
    public ApiResponse<KnowledgeDocumentResponse> update(
            @PathVariable UUID id,
            @Valid @RequestBody KnowledgeDocumentUpdateRequest request) {
        return ApiResponse.ok("Knowledge document updated", service.update(id, request));
    }

    @PostMapping("/{id}/submit-review")
    public ApiResponse<KnowledgeDocumentResponse> submitReview(
            @PathVariable UUID id,
            @RequestParam(required = false) UUID versionId) {
        return ApiResponse.ok("Knowledge document submitted for review", service.submitForReview(id, versionId));
    }

    @PostMapping("/{id}/approve")
    public ApiResponse<KnowledgeDocumentResponse> approve(
            @PathVariable UUID id,
            @RequestParam(required = false) UUID versionId,
            @Valid @RequestBody(required = false) KnowledgeReviewRequest request,
            Authentication authentication) {
        return ApiResponse.ok(
                "Knowledge document approved",
                service.approve(id, versionId, request == null ? null : request.note(), authentication.getName()));
    }

    @PostMapping("/{id}/reject")
    public ApiResponse<KnowledgeDocumentResponse> reject(
            @PathVariable UUID id,
            @RequestParam(required = false) UUID versionId,
            @Valid @RequestBody KnowledgeReviewRequest request,
            Authentication authentication) {
        return ApiResponse.ok(
                "Knowledge document rejected",
                service.reject(id, versionId, request.note(), authentication.getName()));
    }

    @PostMapping("/{id}/archive")
    public ApiResponse<KnowledgeDocumentResponse> archive(
            @PathVariable UUID id, Authentication authentication) {
        return ApiResponse.ok(
                "Knowledge document archived", service.archive(id, authentication.getName()));
    }

    @PostMapping("/{id}/publish")
    public ApiResponse<KnowledgeSyncJobResponse> publish(
            @PathVariable UUID id,
            @RequestParam(required = false) UUID versionId) {
        KnowledgeSyncJobResponse job = indexingService.enqueueIndexing(
                id, versionId, KnowledgeIndexingService.JOB_TYPE_INDEX_VERSION);
        indexingService.triggerAsync(job.id());
        return ApiResponse.ok("Knowledge document indexing queued", job);
    }

    @GetMapping("/{id}/jobs")
    public ApiResponse<List<KnowledgeSyncJobResponse>> listJobs(@PathVariable UUID id) {
        return ApiResponse.ok("Knowledge indexing jobs retrieved", indexingService.listJobs(id));
    }

    @PostMapping("/sync/repository")
    public ApiResponse<KnowledgeSyncSummaryResponse> syncRepository() {
        return ApiResponse.ok("Repository knowledge sync queued", syncService.syncRepositorySources(true));
    }

    @PostMapping("/sync/system")
    public ApiResponse<KnowledgeSyncSummaryResponse> syncSystem() {
        return ApiResponse.ok("System Blog & Product knowledge sync queued", syncService.syncSystemSources(true));
    }

    @GetMapping("/{documentId}/versions/{versionId}/preview")
    public ApiResponse<KnowledgePreviewResponse> preview(
            @PathVariable UUID documentId, @PathVariable UUID versionId) {
        return ApiResponse.ok("Knowledge version preview extracted", service.previewVersion(documentId, versionId));
    }

    @GetMapping("/{documentId}/versions/{versionId}/download")
    public ResponseEntity<Resource> download(
            @PathVariable UUID documentId, @PathVariable UUID versionId) {
        KnowledgeDownload download = service.download(documentId, versionId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(download.mimeType()))
                .header(
                        HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment()
                                .filename(download.filename(), StandardCharsets.UTF_8)
                                .build()
                                .toString())
                .body(download.resource());
    }
}
