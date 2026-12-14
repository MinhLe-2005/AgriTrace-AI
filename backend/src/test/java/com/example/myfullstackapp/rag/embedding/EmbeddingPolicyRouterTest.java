package com.example.myfullstackapp.rag.embedding;

import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.repository.KnowledgeEmbeddingProfileRepository;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class EmbeddingPolicyRouterTest {
    private final KnowledgeEmbeddingProfileRepository profiles = mock(KnowledgeEmbeddingProfileRepository.class);
    private final EmbeddingPolicyRouter router = new EmbeddingPolicyRouter(profiles);

    private final KnowledgeEmbeddingProfile gemini = KnowledgeEmbeddingProfile.builder()
            .code("gemini-embedding-001-1024")
            .provider("GEMINI")
            .model("gemini-embedding-001")
            .dimensions(1024)
            .externalProcessing(true)
            .active(true)
            .build();

    private final KnowledgeEmbeddingProfile local = KnowledgeEmbeddingProfile.builder()
            .code("local-bge-m3-1024")
            .provider("LOCAL")
            .model("bge-m3")
            .dimensions(1024)
            .externalProcessing(false)
            .active(true)
            .build();

    @Test
    void routesPublicAndApprovedInternalToExternalProfile() {
        when(profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(true))
                .thenReturn(Optional.of(gemini));

        KnowledgeDocument pub = KnowledgeDocument.builder()
                .sensitivity(KnowledgeSensitivity.PUBLIC).allowExternalProcessing(true).build();
        KnowledgeDocument approvedInternal = KnowledgeDocument.builder()
                .sensitivity(KnowledgeSensitivity.INTERNAL).allowExternalProcessing(true).build();

        assertEquals(gemini.getCode(), router.selectProfile(pub).getCode());
        assertEquals(gemini.getCode(), router.selectProfile(approvedInternal).getCode());
    }

    @Test
    void blocksRestrictedAndPrivateInternalWhenNoLocalProfileExists() {
        when(profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(true))
                .thenReturn(Optional.of(gemini));
        when(profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(false))
                .thenReturn(Optional.empty());

        KnowledgeDocument restricted = KnowledgeDocument.builder()
                .sensitivity(KnowledgeSensitivity.RESTRICTED).allowExternalProcessing(false).build();
        KnowledgeDocument privateInternal = KnowledgeDocument.builder()
                .sensitivity(KnowledgeSensitivity.INTERNAL).allowExternalProcessing(false).build();

        assertThrows(EmbeddingPolicyException.class, () -> router.selectProfile(restricted));
        assertThrows(EmbeddingPolicyException.class, () -> router.selectProfile(privateInternal));
    }

    @Test
    void routesRestrictedToLocalProfileWhenConfigured() {
        when(profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(false))
                .thenReturn(Optional.of(local));

        KnowledgeDocument restricted = KnowledgeDocument.builder()
                .sensitivity(KnowledgeSensitivity.RESTRICTED).allowExternalProcessing(false).build();

        assertEquals(local.getCode(), router.selectProfile(restricted).getCode());
    }
}
