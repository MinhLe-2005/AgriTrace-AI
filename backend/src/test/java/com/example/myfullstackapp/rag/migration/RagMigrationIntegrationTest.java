package com.example.myfullstackapp.rag.migration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

import java.sql.DriverManager;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class RagMigrationIntegrationTest {
    @Test
    void migrationIsIsolatedRepeatableAndValidOnDisposableSchema() throws Exception {
        String url = System.getenv("SPRING_DATASOURCE_URL");
        String user = firstNonBlank(System.getenv("SPRING_DATASOURCE_USERNAME"), System.getenv("POSTGRES_USER"));
        String password = firstNonBlank(System.getenv("SPRING_DATASOURCE_PASSWORD"), System.getenv("POSTGRES_PASSWORD"));
        assumeTrue(url != null && !url.isBlank() && user != null && password != null,
                "A PostgreSQL test endpoint is required");

        String schema = "rag_test_" + UUID.randomUUID().toString().replace("-", "");
        assertTrue(schema.matches("rag_test_[a-f0-9]{32}"));
        int publicTablesBefore = countPublicTables(url, user, password);
        Flyway flyway = Flyway.configure()
                .dataSource(url, user, password)
                .locations("classpath:db/rag-migration")
                .schemas(schema)
                .defaultSchema(schema)
                .table("flyway_schema_history")
                .createSchemas(true)
                .cleanDisabled(false)
                .placeholders(Map.of("rag_schema", schema))
                .load();

        try {
            assertEquals(4, flyway.migrate().migrationsExecuted);
            assertTrue(flyway.validateWithResult().validationSuccessful);
            assertEquals(0, flyway.migrate().migrationsExecuted);
            assertEquals(publicTablesBefore, countPublicTables(url, user, password));

            Set<String> tables = tablesInSchema(url, user, password, schema);
            assertTrue(tables.contains("knowledge_documents"));
            assertTrue(tables.contains("knowledge_document_versions"));
            assertTrue(tables.contains("knowledge_chunks"));
            assertTrue(tables.contains("flyway_schema_history"));
            assertEquals(9, tables.size());

            executeReviewedRollback(url, user, password, schema);
            assertEquals(Set.of("flyway_schema_history"), tablesInSchema(url, user, password, schema));
        } finally {
            flyway.clean();
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("DROP SCHEMA IF EXISTS \"" + schema + "\" CASCADE");
            }
        }
    }

    @Test
    void appliesValidatedMigrationToDevelopmentRagSchemaOnlyWhenExplicitlyEnabled() throws Exception {
        assumeTrue("true".equalsIgnoreCase(System.getenv("RAG_APPLY_CURRENT_SCHEMA")),
                "Set RAG_APPLY_CURRENT_SCHEMA=true for the explicit development migration");
        String url = System.getenv("SPRING_DATASOURCE_URL");
        String user = firstNonBlank(System.getenv("SPRING_DATASOURCE_USERNAME"), System.getenv("POSTGRES_USER"));
        String password = firstNonBlank(System.getenv("SPRING_DATASOURCE_PASSWORD"), System.getenv("POSTGRES_PASSWORD"));
        assumeTrue(url != null && !url.isBlank() && user != null && password != null,
                "A PostgreSQL development endpoint is required");

        int publicTablesBefore = countPublicTables(url, user, password);
        Flyway flyway = Flyway.configure()
                .dataSource(url, user, password)
                .locations("classpath:db/rag-migration")
                .schemas("rag")
                .defaultSchema("rag")
                .table("flyway_schema_history")
                .createSchemas(true)
                .cleanDisabled(true)
                .placeholders(Map.of("rag_schema", "rag"))
                .load();

        int executed = flyway.migrate().migrationsExecuted;
        assertTrue(executed >= 0 && executed <= 4);
        assertTrue(flyway.validateWithResult().validationSuccessful);
        assertEquals(publicTablesBefore, countPublicTables(url, user, password));
        assertEquals(9, tablesInSchema(url, user, password, "rag").size());
    }

    private static int countPublicTables(String url, String user, String password) throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.prepareStatement(
                     "select count(*) from information_schema.tables where table_schema = 'public'");
             var result = statement.executeQuery()) {
            result.next();
            return result.getInt(1);
        }
    }

    private static Set<String> tablesInSchema(String url, String user, String password, String schema) throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.prepareStatement(
                     "select table_name from information_schema.tables where table_schema = ?")) {
            statement.setString(1, schema);
            try (var result = statement.executeQuery()) {
                Set<String> tables = new HashSet<>();
                while (result.next()) tables.add(result.getString(1));
                return tables;
            }
        }
    }

    private static void executeReviewedRollback(String url, String user, String password, String schema) throws Exception {
        for (String resource : new String[] {
                "/db/rag-rollback/V4__drop_version_review_workflow.sql",
                "/db/rag-rollback/V3__drop_active_indexing_job_guard.sql",
                "/db/rag-rollback/V2__drop_allow_external_processing_and_seed_profiles.sql",
                "/db/rag-rollback/V1__drop_knowledge_foundation.sql"
        }) {
            try (var input = RagMigrationIntegrationTest.class.getResourceAsStream(resource)) {
                if (input == null) throw new IllegalStateException("Missing reviewed RAG rollback SQL: " + resource);
                String sql = new String(input.readAllBytes(), StandardCharsets.UTF_8)
                        .replace("${rag_schema}", schema);
                try (var connection = DriverManager.getConnection(url, user, password);
                     var statement = connection.createStatement()) {
                    statement.execute(sql);
                }
            }
        }
    }

    private static String firstNonBlank(String primary, String fallback) {
        return primary != null && !primary.isBlank() ? primary : fallback;
    }
}
