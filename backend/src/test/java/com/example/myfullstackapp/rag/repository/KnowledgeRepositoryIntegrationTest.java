package com.example.myfullstackapp.rag.repository;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DataJpaTest(properties = {
        "spring.flyway.enabled=false",
        "spring.jpa.hibernate.ddl-auto=none"
})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@EnabledIfEnvironmentVariable(named = "SPRING_DATASOURCE_URL", matches = ".+")
class KnowledgeRepositoryIntegrationTest {
    @Autowired
    private KnowledgeDocumentRepository documents;

    @Autowired
    private KnowledgeDocumentVersionRepository versions;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        String url = required("SPRING_DATASOURCE_URL", null);
        String user = required("SPRING_DATASOURCE_USERNAME", "POSTGRES_USER");
        String password = required("SPRING_DATASOURCE_PASSWORD", "POSTGRES_PASSWORD");
        registry.add("spring.datasource.url", () -> url);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> password);
    }

    @Test
    void persistsDocumentRolesAndVersionInsideRollbackTransaction() {
        UUID documentId = UUID.randomUUID();
        KnowledgeDocument document = documents.saveAndFlush(KnowledgeDocument.builder()
                .id(documentId)
                .title("Repository mapping test")
                .sourceType(KnowledgeSourceType.UPLOAD)
                .status(KnowledgeDocumentStatus.DRAFT)
                .sensitivity(KnowledgeSensitivity.INTERNAL)
                .language(KnowledgeLanguage.EN)
                .allowedRoles(new LinkedHashSet<>(Set.of(RoleName.ADMIN, RoleName.FARMER)))
                .createdBy("integration-test@agritrace.local")
                .build());
        UUID versionId = UUID.randomUUID();
        versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                .id(versionId)
                .document(document)
                .versionNumber(1)
                .originalFilename("test.txt")
                .storageKey(documentId + "/" + versionId + "/test.txt")
                .mimeType("text/plain")
                .byteSize(4)
                .sha256("a".repeat(64))
                .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                .createdBy("integration-test@agritrace.local")
                .build());
        document.setCurrentVersionId(versionId);
        documents.saveAndFlush(document);

        KnowledgeDocument reloaded = documents.findById(documentId).orElseThrow();
        assertEquals(versionId, reloaded.getCurrentVersionId());
        assertEquals(Set.of(RoleName.ADMIN, RoleName.FARMER), reloaded.getAllowedRoles());
        assertEquals(1, versions.findByDocumentIdOrderByVersionNumberDesc(documentId).size());
        assertTrue(documents.findByStatusOrderByUpdatedAtDesc(KnowledgeDocumentStatus.DRAFT)
                .stream()
                .anyMatch(item -> item.getId().equals(documentId)));
    }

    private static String required(String primary, String fallback) {
        String value = System.getenv(primary);
        if ((value == null || value.isBlank()) && fallback != null) value = System.getenv(fallback);
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("Missing database environment variable: " + primary);
        }
        return value;
    }
}
