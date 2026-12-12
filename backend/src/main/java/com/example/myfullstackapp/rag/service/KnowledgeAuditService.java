package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.retrieval.RankedChunk;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Array;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class KnowledgeAuditService {
    private static final String INSERT_AUDIT_SQL = """
            INSERT INTO rag.knowledge_retrieval_audits (
                id,
                query_fingerprint,
                actor_id,
                actor_email,
                actor_roles,
                selected_chunk_ids,
                scores,
                latency_ms,
                outcome
            ) VALUES (?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?)
            """;

    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public void record(
            String normalizedQuery,
            String actorEmail,
            Set<RoleName> actorRoles,
            List<RankedChunk> chunks,
            long latencyMs,
            String outcome) {
        try {
            String fingerprint = sha256(normalizedQuery == null ? "" : normalizedQuery);
            String rolesCsv = actorRoles == null || actorRoles.isEmpty()
                    ? "GUEST"
                    : actorRoles.stream().map(Enum::name).sorted().collect(Collectors.joining(","));
            UUID[] chunkIds = chunks == null
                    ? new UUID[0]
                    : chunks.stream().map(RankedChunk::chunkId).toArray(UUID[]::new);
            String scoresJson = buildScoresJson(chunks);
            String redactedEmail = redactEmail(actorEmail);

            jdbcTemplate.update(connection -> {
                var ps = connection.prepareStatement(INSERT_AUDIT_SQL);
                Array sqlChunkIds = connection.createArrayOf("uuid", chunkIds);
                ps.setObject(1, UUID.randomUUID());
                ps.setString(2, fingerprint);
                ps.setObject(3, null);
                ps.setString(4, redactedEmail);
                ps.setString(5, rolesCsv);
                ps.setArray(6, sqlChunkIds);
                ps.setString(7, scoresJson);
                ps.setInt(8, (int) Math.min(Integer.MAX_VALUE, Math.max(0L, latencyMs)));
                ps.setString(9, outcome);
                return ps;
            });
        } catch (Exception exception) {
            log.warn("Failed to record RAG retrieval audit: {}", exception.getMessage());
        }
    }

    private String buildScoresJson(List<RankedChunk> chunks) {
        if (chunks == null || chunks.isEmpty()) return "{}";
        try {
            Map<String, Object> map = new LinkedHashMap<>();
            for (RankedChunk chunk : chunks) {
                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("rrf", round4(chunk.rrfScore()));
                if (chunk.vectorSimilarity() != null) entry.put("vector", round4(chunk.vectorSimilarity()));
                if (chunk.textScore() != null) entry.put("text", round4(chunk.textScore()));
                map.put(chunk.chunkId().toString(), entry);
            }
            return objectMapper.writeValueAsString(map);
        } catch (Exception exception) {
            return "{}";
        }
    }

    static String redactEmail(String email) {
        if (email == null || email.isBlank()) return "guest";
        String trimmed = email.trim();
        int at = trimmed.indexOf('@');
        if (at <= 1) return "***" + (at >= 0 ? trimmed.substring(at) : "");
        return trimmed.charAt(0) + "***" + trimmed.substring(at);
    }

    static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    private static double round4(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }
}
