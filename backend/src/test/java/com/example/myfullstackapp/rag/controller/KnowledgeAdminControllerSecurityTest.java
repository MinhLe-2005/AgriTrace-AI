package com.example.myfullstackapp.rag.controller;

import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.dto.KnowledgeDocumentResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncSummaryResponse;
import com.example.myfullstackapp.rag.service.KnowledgeDocumentService;
import com.example.myfullstackapp.rag.service.KnowledgeIndexingService;
import com.example.myfullstackapp.rag.service.KnowledgeSyncService;
import com.example.myfullstackapp.security.CustomUserDetailsService;
import com.example.myfullstackapp.security.JwtTokenService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(KnowledgeAdminController.class)
@Import(KnowledgeAdminControllerSecurityTest.MethodSecurityConfiguration.class)
class KnowledgeAdminControllerSecurityTest {
    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private KnowledgeDocumentService service;
    @MockitoBean
    private KnowledgeIndexingService indexingService;
    @MockitoBean
    private KnowledgeSyncService syncService;
    @MockitoBean
    private JwtTokenService jwtTokenService;
    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @TestConfiguration
    @EnableMethodSecurity
    static class MethodSecurityConfiguration {}

    @Test
    void adminCanListKnowledgeDocuments() throws Exception {
        when(service.list(null)).thenReturn(List.of());

        mvc.perform(get("/api/v1/admin/knowledge/documents").with(user("admin@example.com").roles("ADMIN")))
                .andExpect(status().isOk());
    }

    @Test
    void nonAdminCannotAccessKnowledgeManagement() throws Exception {
        mvc.perform(get("/api/v1/admin/knowledge/documents").with(user("farmer@example.com").roles("FARMER")))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCanCreateMultipartDraftAndActorComesFromAuthentication() throws Exception {
        UUID createdId = UUID.randomUUID();
        when(service.create(any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(new KnowledgeDocumentResponse(
                        createdId, "Public guide", null, KnowledgeSourceType.UPLOAD,
                        KnowledgeDocumentStatus.DRAFT, KnowledgeSensitivity.PUBLIC, true, KnowledgeLanguage.EN,
                        UUID.randomUUID(), Set.of(), "admin@example.com", null, null,
                        null, null, null, null, Instant.now(), Instant.now(), List.of()));
        MockMultipartFile file = new MockMultipartFile(
                "file", "guide.txt", "text/plain", "public guide".getBytes());

        mvc.perform(multipart("/api/v1/admin/knowledge/documents")
                        .file(file)
                        .param("title", "Public guide")
                        .param("language", "EN")
                        .param("sensitivity", "PUBLIC")
                        .with(user("admin@example.com").roles("ADMIN"))
                        .with(csrf()))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/v1/admin/knowledge/documents/" + createdId));

        verify(service).create(
                eq("Public guide"),
                eq(null),
                eq(KnowledgeLanguage.EN),
                eq(KnowledgeSensitivity.PUBLIC),
                eq(null),
                eq(null),
                any(),
                eq("admin@example.com"));
    }

    @Test
    void nonAdminCannotMutateOrDownloadKnowledgeDocuments() throws Exception {
        UUID docId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        var farmer = user("farmer@example.com").roles("FARMER");

        mvc.perform(put("/api/v1/admin/knowledge/documents/" + docId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"T\",\"language\":\"VI\",\"sensitivity\":\"PUBLIC\"}")
                        .with(farmer).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/knowledge/documents/" + docId + "/approve")
                        .with(farmer).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/knowledge/documents/" + docId + "/reject")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"no\"}")
                        .with(farmer).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/knowledge/documents/" + docId + "/archive")
                        .with(farmer).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/admin/knowledge/documents/" + docId + "/versions/" + versionId + "/download")
                        .with(farmer))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/knowledge/documents/sync/system")
                        .with(farmer).with(csrf()))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCanTriggerSystemKnowledgeSync() throws Exception {
        when(syncService.syncSystemSources(true))
                .thenReturn(new KnowledgeSyncSummaryResponse(2, 2, 0, List.of("ok")));

        mvc.perform(post("/api/v1/admin/knowledge/documents/sync/system")
                        .with(user("admin@example.com").roles("ADMIN"))
                        .with(csrf()))
                .andExpect(status().isOk());

        verify(syncService).syncSystemSources(true);
    }
}
