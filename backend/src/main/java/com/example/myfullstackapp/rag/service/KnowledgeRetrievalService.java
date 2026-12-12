package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.dto.KnowledgeSearchResponse;
import com.example.myfullstackapp.rag.embedding.EmbeddingClient;
import com.example.myfullstackapp.rag.repository.KnowledgeEmbeddingProfileRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeRetrievalRepository;
import com.example.myfullstackapp.rag.retrieval.HybridRanker;
import com.example.myfullstackapp.rag.retrieval.KnowledgeRetrievalCache;
import com.example.myfullstackapp.rag.retrieval.RankedChunk;
import com.example.myfullstackapp.rag.retrieval.RetrievalCandidate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;

@Slf4j
@Service
@RequiredArgsConstructor
public class KnowledgeRetrievalService {
    public static final int DEFAULT_TOP_K = 5;
    private static final int CANDIDATE_POOL_MULTIPLIER = 3;

    private final KnowledgeRetrievalRepository retrievalRepository;
    private final KnowledgeEmbeddingProfileRepository profileRepository;
    private final List<EmbeddingClient> embeddingClients;
    private final HybridRanker ranker;
    private final KnowledgeRetrievalCache cache;
    private final KnowledgeAuditService auditService;

    public KnowledgeSearchResponse search(
            String rawQuery,
            Integer requestedTopK,
            String actorEmail,
            Set<RoleName> effectiveRoles,
            boolean includeDiagnostics) {
        long startNanos = System.nanoTime();
        String normalizedQuery = normalizeQuery(rawQuery);
        if (normalizedQuery.isEmpty()) {
            throw new IllegalArgumentException("Câu truy vấn không được để trống");
        }
        int topK = requestedTopK == null ? DEFAULT_TOP_K : Math.max(1, Math.min(10, requestedTopK));
        Set<RoleName> safeRoles = effectiveRoles == null ? Set.of() : new LinkedHashSet<>(effectiveRoles);

        long revision = retrievalRepository.getCurrentRevision();
        List<KnowledgeEmbeddingProfile> activeProfiles = profileRepository.findByActiveTrueOrderByCreatedAtAsc();
        List<String> profileCodes = activeProfiles.stream().map(KnowledgeEmbeddingProfile::getCode).toList();

        String cacheKey = KnowledgeRetrievalCache.buildKey(revision, safeRoles, profileCodes, topK, normalizedQuery);
        Optional<List<RankedChunk>> cached = cache.get(cacheKey);
        if (cached.isPresent()) {
            List<RankedChunk> hits = cached.get();
            long latencyMs = elapsedMs(startNanos);
            String mode = hits.isEmpty() ? "NO_EVIDENCE" : "CACHE_HIT";
            auditService.record(normalizedQuery, actorEmail, safeRoles, hits, latencyMs, mode);
            return buildResponse(hits, mode, latencyMs, revision, true, safeRoles, profileCodes, hits.size(), includeDiagnostics);
        }

        int candidateLimit = Math.max(12, topK * CANDIDATE_POOL_MULTIPLIER);

        CompletableFuture<List<RetrievalCandidate>> fullTextFuture = CompletableFuture.supplyAsync(() -> {
            try {
                return retrievalRepository.searchByFullText(normalizedQuery, safeRoles, candidateLimit);
            } catch (Exception exception) {
                log.warn("Full-text RAG search failed: {}", exception.getMessage());
                return List.of();
            }
        });

        List<CompletableFuture<VectorBranchResult>> vectorFutures = activeProfiles.stream()
                .map(profile -> CompletableFuture.supplyAsync(
                        () -> runVectorBranch(profile, normalizedQuery, safeRoles, candidateLimit)))
                .toList();

        List<RetrievalCandidate> fullTextHits = fullTextFuture.join();
        List<List<RetrievalCandidate>> vectorLists = new ArrayList<>();
        boolean anyVectorSucceeded = false;
        int totalCandidates = fullTextHits.size();

        for (CompletableFuture<VectorBranchResult> future : vectorFutures) {
            VectorBranchResult branch = future.join();
            if (branch.succeeded()) {
                anyVectorSucceeded = true;
                vectorLists.add(branch.candidates());
                totalCandidates += branch.candidates().size();
            }
        }

        List<RankedChunk> ranked = ranker.rank(vectorLists, fullTextHits, topK);
        String retrievalMode;
        if (ranked.isEmpty()) {
            retrievalMode = "NO_EVIDENCE";
        } else if (anyVectorSucceeded) {
            retrievalMode = "HYBRID";
        } else {
            retrievalMode = "KEYWORD_ONLY";
        }

        if (anyVectorSucceeded || !ranked.isEmpty()) {
            cache.put(cacheKey, ranked);
        }

        long latencyMs = elapsedMs(startNanos);
        auditService.record(normalizedQuery, actorEmail, safeRoles, ranked, latencyMs, retrievalMode);
        return buildResponse(
                ranked,
                retrievalMode,
                latencyMs,
                revision,
                false,
                safeRoles,
                profileCodes,
                totalCandidates,
                includeDiagnostics);
    }

    private VectorBranchResult runVectorBranch(
            KnowledgeEmbeddingProfile profile,
            String normalizedQuery,
            Set<RoleName> roles,
            int limit) {
        try {
            EmbeddingClient client = embeddingClients.stream()
                    .filter(c -> c.supports(profile.getProvider()))
                    .findFirst()
                    .orElse(null);
            if (client == null) {
                return new VectorBranchResult(false, List.of());
            }
            float[] queryVector = client.embedQuery(profile, normalizedQuery);
            List<RetrievalCandidate> hits = retrievalRepository.searchByVector(
                    profile.getCode(), queryVector, roles, limit);
            return new VectorBranchResult(true, hits);
        } catch (Exception exception) {
            log.warn("Vector search failed for profile {} (falling back to keyword): {}",
                    profile.getCode(), exception.getMessage());
            return new VectorBranchResult(false, List.of());
        }
    }

    private KnowledgeSearchResponse buildResponse(
            List<RankedChunk> ranked,
            String mode,
            long latencyMs,
            long revision,
            boolean cacheHit,
            Set<RoleName> effectiveRoles,
            List<String> profilesQueried,
            int totalCandidates,
            boolean includeDiagnostics) {
        List<KnowledgeSearchResponse.RetrievedChunkItem> items = ranked.stream()
                .map(chunk -> new KnowledgeSearchResponse.RetrievedChunkItem(
                        chunk.chunkId(),
                        chunk.documentId(),
                        chunk.title(),
                        chunk.headingPath(),
                        chunk.pageNumber(),
                        chunk.content(),
                        chunk.sensitivity(),
                        chunk.language(),
                        includeDiagnostics
                                ? new KnowledgeSearchResponse.ScoreDetails(
                                        chunk.embeddingProfileCode(),
                                        chunk.vectorSimilarity(),
                                        chunk.textScore(),
                                        chunk.rrfScore())
                                : null))
                .toList();

        KnowledgeSensitivity highest = highestSensitivity(ranked);
        KnowledgeSearchResponse.RetrievalDiagnostics diagnostics = includeDiagnostics
                ? new KnowledgeSearchResponse.RetrievalDiagnostics(
                        revision, cacheHit, Set.copyOf(effectiveRoles), profilesQueried, totalCandidates)
                : null;

        return new KnowledgeSearchResponse(!items.isEmpty(), mode, highest, latencyMs, items, diagnostics);
    }

    private static KnowledgeSensitivity highestSensitivity(List<RankedChunk> chunks) {
        KnowledgeSensitivity highest = null;
        for (RankedChunk chunk : chunks) {
            if (chunk.sensitivity() == KnowledgeSensitivity.RESTRICTED) return KnowledgeSensitivity.RESTRICTED;
            if (chunk.sensitivity() == KnowledgeSensitivity.INTERNAL) highest = KnowledgeSensitivity.INTERNAL;
            else if (highest == null) highest = KnowledgeSensitivity.PUBLIC;
        }
        return highest;
    }

    private static String normalizeQuery(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("\\s+", " ");
    }

    private static long elapsedMs(long startNanos) {
        return Math.max(0L, (System.nanoTime() - startNanos) / 1_000_000L);
    }

    private record VectorBranchResult(boolean succeeded, List<RetrievalCandidate> candidates) {}
}
