package com.example.myfullstackapp.rag.repository;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
@RequiredArgsConstructor
public class KnowledgeChunkRepository {
    private static final String DELETE_BY_VERSION_SQL =
            "DELETE FROM rag.knowledge_chunks WHERE version_id = ?";

    private static final String INSERT_CHUNK_SQL = """
            INSERT INTO rag.knowledge_chunks (
                id,
                version_id,
                sequence_number,
                heading_path,
                page_number,
                content,
                token_count,
                embedding_profile_code,
                embedding,
                metadata
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS extensions.vector), CAST(? AS jsonb))
            """;

    private static final String COUNT_BY_VERSION_SQL =
            "SELECT COUNT(*) FROM rag.knowledge_chunks WHERE version_id = ?";

    private final JdbcTemplate jdbcTemplate;

    public void replaceVersionChunks(UUID versionId, List<KnowledgeChunkRecord> chunks) {
        jdbcTemplate.update(DELETE_BY_VERSION_SQL, versionId);
        if (chunks.isEmpty()) {
            return;
        }
        jdbcTemplate.batchUpdate(
                INSERT_CHUNK_SQL,
                chunks,
                100,
                (ps, chunk) -> {
                    ps.setObject(1, chunk.id());
                    ps.setObject(2, chunk.versionId());
                    ps.setInt(3, chunk.sequenceNumber());
                    ps.setString(4, chunk.headingPath());
                    if (chunk.pageNumber() == null) {
                        ps.setNull(5, java.sql.Types.INTEGER);
                    } else {
                        ps.setInt(5, chunk.pageNumber());
                    }
                    ps.setString(6, chunk.content());
                    ps.setInt(7, chunk.tokenCount());
                    ps.setString(8, chunk.embeddingProfileCode());
                    ps.setString(9, toPgVectorLiteral(chunk.embedding()));
                    ps.setString(10, chunk.metadataJson() == null ? "{}" : chunk.metadataJson());
                });
    }

    public int countByVersionId(UUID versionId) {
        Integer count = jdbcTemplate.queryForObject(COUNT_BY_VERSION_SQL, Integer.class, versionId);
        return count == null ? 0 : count;
    }

    static String toPgVectorLiteral(float[] vector) {
        if (vector == null || vector.length == 0) {
            throw new IllegalArgumentException("Embedding vector must not be empty");
        }
        StringBuilder builder = new StringBuilder(vector.length * 10);
        builder.append('[');
        for (int i = 0; i < vector.length; i++) {
            if (i > 0) builder.append(',');
            float value = vector[i];
            if (!Float.isFinite(value)) {
                throw new IllegalArgumentException("Embedding vector contains non-finite value");
            }
            builder.append(value);
        }
        builder.append(']');
        return builder.toString();
    }
}
