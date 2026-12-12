package com.example.myfullstackapp.rag.retrieval;

import com.example.myfullstackapp.entity.RoleName;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

public interface KnowledgeRetrievalCache {
    Optional<List<RankedChunk>> get(String key);

    void put(String key, List<RankedChunk> chunks);

    static String buildKey(
            long revision,
            Set<RoleName> roles,
            List<String> profileCodes,
            int topK,
            String normalizedQuery) {
        String rolePart = roles == null || roles.isEmpty()
                ? "GUEST"
                : roles.stream().map(Enum::name).sorted().collect(Collectors.joining(","));
        String profilePart = profileCodes == null || profileCodes.isEmpty()
                ? "NONE"
                : profileCodes.stream().sorted().collect(Collectors.joining(","));
        String queryHash = sha256(normalizedQuery == null ? "" : normalizedQuery);
        return "rag:ret:v1:rev=" + revision
                + ":roles=" + rolePart
                + ":profiles=" + profilePart
                + ":k=" + topK
                + ":q=" + queryHash;
    }

    private static String sha256(String input) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    class InMemory implements KnowledgeRetrievalCache {
        private record Entry(List<RankedChunk> value, Instant expiresAt) {}

        private final ConcurrentHashMap<String, Entry> store = new ConcurrentHashMap<>();
        private final Duration ttl;
        private final int maxEntries;

        public InMemory(Duration ttl, int maxEntries) {
            this.ttl = ttl;
            this.maxEntries = Math.max(16, maxEntries);
        }

        @Override
        public Optional<List<RankedChunk>> get(String key) {
            Entry entry = store.get(key);
            if (entry == null) return Optional.empty();
            if (Instant.now().isAfter(entry.expiresAt())) {
                store.remove(key, entry);
                return Optional.empty();
            }
            return Optional.of(entry.value());
        }

        @Override
        public void put(String key, List<RankedChunk> chunks) {
            if (store.size() >= maxEntries) {
                Instant now = Instant.now();
                store.entrySet().removeIf(e -> now.isAfter(e.getValue().expiresAt()));
                if (store.size() >= maxEntries) {
                    store.clear();
                }
            }
            store.put(key, new Entry(List.copyOf(chunks), Instant.now().plus(ttl)));
        }
    }
}
