package com.example.myfullstackapp.rag.controller;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.dto.KnowledgeSearchResponse;
import com.example.myfullstackapp.rag.service.KnowledgeRetrievalService;
import com.example.myfullstackapp.security.CustomUserDetailsService;
import com.example.myfullstackapp.security.JwtTokenService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Set;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(KnowledgeSearchController.class)
@Import(KnowledgeSearchControllerSecurityTest.MethodSecurityConfiguration.class)
class KnowledgeSearchControllerSecurityTest {
    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private KnowledgeRetrievalService retrievalService;
    @MockitoBean
    private JwtTokenService jwtTokenService;
    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @TestConfiguration
    @EnableMethodSecurity
    static class MethodSecurityConfiguration {}

    @Test
    void farmerSearchUsesSpringSecurityRolesAndDisablesDiagnostics() throws Exception {
        when(retrievalService.search(any(), any(), any(), any(), eq(false)))
                .thenReturn(new KnowledgeSearchResponse(false, "NO_EVIDENCE", null, 5L, List.of(), null));

        mvc.perform(post("/api/v1/knowledge/search")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"query\":\"chứng nhận VietGAP\",\"topK\":5}")
                        .with(user("farmer@agritrace.vn").roles("FARMER"))
                        .with(csrf()))
                .andExpect(status().isOk());

        verify(retrievalService).search(
                eq("chứng nhận VietGAP"),
                eq(5),
                eq("farmer@agritrace.vn"),
                eq(Set.of(RoleName.FARMER)),
                eq(false));
    }

    @Test
    void nonAdminCannotCallRetrievalDebugEndpoint() throws Exception {
        mvc.perform(post("/api/v1/admin/knowledge/retrieval-debug")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"query\":\"test\"}")
                        .with(user("farmer@agritrace.vn").roles("FARMER"))
                        .with(csrf()))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCanCallRetrievalDebugWithSimulatedRoles() throws Exception {
        when(retrievalService.search(any(), any(), any(), any(), eq(true)))
                .thenReturn(new KnowledgeSearchResponse(false, "NO_EVIDENCE", null, 4L, List.of(), null));

        mvc.perform(post("/api/v1/admin/knowledge/retrieval-debug")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"query\":\"test\",\"topK\":4,\"simulateRoles\":[\"CUSTOMER\"]}")
                        .with(user("admin@agritrace.vn").roles("ADMIN"))
                        .with(csrf()))
                .andExpect(status().isOk());

        verify(retrievalService).search(
                eq("test"),
                eq(4),
                eq("admin@agritrace.vn"),
                eq(Set.of(RoleName.CUSTOMER)),
                eq(true));
    }
}
