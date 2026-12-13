package com.example.myfullstackapp.rag.repository;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.retrieval.RetrievalCandidate;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Array;
import java.sql.Connection;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Repository
@RequiredArgsConstructor
public class KnowledgeRetrievalRepository {
    private static final String REVISION_SQL =
            "SELECT revision FROM rag.knowledge_revisions WHERE id = 1";

    private static final String VECTOR_SEARCH_SQL = """
            SELECT
                c.id AS chunk_id,
                d.id AS document_id,
                c.version_id,
                d.title,
                c.heading_path,
                c.page_number,
                c.content,
                c.token_count,
                d.sensitivity,
                d.language,
                c.embedding_profile_code,
                (1.0 - (c.embedding <=> CAST(? AS extensions.vector))) AS vector_similarity,
                NULL::double precision AS text_score
            FROM rag.knowledge_chunks c
            JOIN rag.knowledge_documents d ON d.current_version_id = c.version_id
            WHERE d.status = 'PUBLISHED'
              AND c.embedding_profile_code = ?
              AND c.embedding IS NOT NULL
              AND (
                  d.sensitivity = 'PUBLIC'
                  OR EXISTS (
                      SELECT 1
                      FROM rag.knowledge_document_roles r
                      WHERE r.document_id = d.id
                        AND r.role_name = ANY(?)
                  )
              )
            ORDER BY c.embedding <=> CAST(? AS extensions.vector) ASC
            LIMIT ?
            """;

    private static final String FULL_TEXT_SEARCH_SQL = """
            WITH q AS (
                SELECT COALESCE(
                    NULLIF(websearch_to_tsquery('simple', ?), ''::tsquery),
                    plainto_tsquery('simple', ?)
                ) AS query
            )
            SELECT
                c.id AS chunk_id,
                d.id AS document_id,
                c.version_id,
                d.title,
                c.heading_path,
                c.page_number,
                c.content,
                c.token_count,
                d.sensitivity,
                d.language,
                c.embedding_profile_code,
                NULL::double precision AS vector_similarity,
                ts_rank_cd(c.search_vector, q.query)::double precision AS text_score
            FROM rag.knowledge_chunks c
            JOIN rag.knowledge_documents d ON d.current_version_id = c.version_id
            CROSS JOIN q
            WHERE d.status = 'PUBLISHED'
              AND q.query <> ''::tsquery
              AND c.search_vector @@ q.query
              AND (
                  d.sensitivity = 'PUBLIC'
                  OR EXISTS (
                      SELECT 1
                      FROM rag.knowledge_document_roles r
                      WHERE r.document_id = d.id
                        AND r.role_name = ANY(?)
                  )
              )
            ORDER BY text_score DESC
            LIMIT ?
            """;

    private static final RowMapper<RetrievalCandidate> ROW_MAPPER = (rs, rowNum) -> {
        Number pageObj = (Number) rs.getObject("page_number");
        Number simObj = (Number) rs.getObject("vector_similarity");
        Number textObj = (Number) rs.getObject("text_score");
        return new RetrievalCandidate(
                rs.getObject("chunk_id", UUID.class),
                rs.getObject("document_id", UUID.class),
                rs.getObject("version_id", UUID.class),
                rs.getString("title"),
                rs.getString("heading_path"),
                pageObj == null ? null : pageObj.intValue(),
                rs.getString("content"),
                rs.getInt("token_count"),
                KnowledgeSensitivity.valueOf(rs.getString("sensitivity")),
                KnowledgeLanguage.valueOf(rs.getString("language")),
                rs.getString("embedding_profile_code"),
                simObj == null ? null : simObj.doubleValue(),
                textObj == null ? null : textObj.doubleValue());
    };

    private final JdbcTemplate jdbcTemplate;

    public long getCurrentRevision() {
        Long rev = jdbcTemplate.queryForObject(REVISION_SQL, Long.class);
        return rev == null ? 0L : rev;
    }

    public List<RetrievalCandidate> searchByVector(
            String profileCode, float[] queryVector, Set<RoleName> roles, int limit) {
        String vectorLiteral = KnowledgeChunkRepository.toPgVectorLiteral(queryVector);
        String[] roleNames = toRoleArray(roles);
        return jdbcTemplate.query(
                connection -> {
                    var ps = connection.prepareStatement(VECTOR_SEARCH_SQL);
                    Array sqlRoles = createRoleSqlArray(connection, roleNames);
                    ps.setString(1, vectorLiteral);
                    ps.setString(2, profileCode);
                    ps.setArray(3, sqlRoles);
                    ps.setString(4, vectorLiteral);
                    ps.setInt(5, limit);
                    return ps;
                },
                ROW_MAPPER);
    }

    public List<RetrievalCandidate> searchByFullText(String queryText, Set<RoleName> roles, int limit) {
        if (queryText == null || queryText.isBlank()) {
            return List.of();
        }
        String[] roleNames = toRoleArray(roles);
        return jdbcTemplate.query(
                connection -> {
                    var ps = connection.prepareStatement(FULL_TEXT_SEARCH_SQL);
                    Array sqlRoles = createRoleSqlArray(connection, roleNames);
                    ps.setString(1, queryText);
                    ps.setString(2, queryText);
                    ps.setArray(3, sqlRoles);
                    ps.setInt(4, limit);
                    return ps;
                },
                ROW_MAPPER);
    }

    private static String[] toRoleArray(Set<RoleName> roles) {
        if (roles == null || roles.isEmpty()) {
            return new String[0];
        }
        return roles.stream().map(Enum::name).sorted().toArray(String[]::new);
    }

    private static Array createRoleSqlArray(Connection connection, String[] roleNames)
            throws java.sql.SQLException {
        return connection.createArrayOf("varchar", roleNames);
    }
}
