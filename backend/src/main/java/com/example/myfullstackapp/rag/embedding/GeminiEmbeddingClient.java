package com.example.myfullstackapp.rag.embedding;

import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Component
public class GeminiEmbeddingClient implements EmbeddingClient {
    private static final String BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models/";
    private static final int MAX_BATCH_SIZE = 50;

    private final RestClient restClient;
    private final ObjectMapper objectMapper;
    private final String apiKey;

    public GeminiEmbeddingClient(
            RestClient.Builder restClientBuilder,
            ObjectMapper objectMapper,
            @Value("${app.rag.gemini-api-key:${GEMINI_API_KEY:}}") String apiKey) {
        this.restClient = restClientBuilder.build();
        this.objectMapper = objectMapper;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
    }

    @Override
    public boolean supports(String provider) {
        return "GEMINI".equalsIgnoreCase(provider);
    }

    @Override
    public List<float[]> embedDocuments(KnowledgeEmbeddingProfile profile, List<String> texts) {
        if (texts == null || texts.isEmpty()) {
            return List.of();
        }
        requireApiKey();
        List<float[]> allVectors = new ArrayList<>(texts.size());
        for (int start = 0; start < texts.size(); start += MAX_BATCH_SIZE) {
            int end = Math.min(texts.size(), start + MAX_BATCH_SIZE);
            List<String> slice = texts.subList(start, end);
            allVectors.addAll(embedBatch(profile, slice, "RETRIEVAL_DOCUMENT"));
        }
        return allVectors;
    }

    @Override
    public float[] embedQuery(KnowledgeEmbeddingProfile profile, String query) {
        requireApiKey();
        List<float[]> vectors = embedBatch(profile, List.of(query), "RETRIEVAL_QUERY");
        if (vectors.isEmpty()) {
            throw new IllegalStateException("Gemini không trả về vector cho câu truy vấn");
        }
        return vectors.get(0);
    }

    private List<float[]> embedBatch(
            KnowledgeEmbeddingProfile profile, List<String> texts, String taskType) {
        String modelPath = "models/" + profile.getModel();
        List<Map<String, Object>> requests = texts.stream()
                .map(text -> Map.<String, Object>of(
                        "model", modelPath,
                        "taskType", taskType,
                        "outputDimensionality", profile.getDimensions(),
                        "content", Map.of("parts", List.of(Map.of("text", text)))))
                .toList();

        String uri = BASE_URL + profile.getModel() + ":batchEmbedContents";
        String body = restClient.post()
                .uri(uri)
                .header("x-goog-api-key", apiKey)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("requests", requests))
                .retrieve()
                .body(String.class);

        try {
            JsonNode root = objectMapper.readTree(body);
            JsonNode embeddingsNode = root.path("embeddings");
            if (!embeddingsNode.isArray() || embeddingsNode.size() != texts.size()) {
                throw new IllegalStateException("Số lượng embedding Gemini trả về không khớp yêu cầu");
            }
            List<float[]> result = new ArrayList<>(texts.size());
            for (JsonNode item : embeddingsNode) {
                JsonNode values = item.path("values");
                if (!values.isArray() || values.size() != profile.getDimensions()) {
                    throw new IllegalStateException(
                            "Số chiều vector Gemini trả về (" + values.size()
                                    + ") không khớp profile (" + profile.getDimensions() + ")");
                }
                float[] vector = new float[profile.getDimensions()];
                for (int i = 0; i < vector.length; i++) {
                    vector[i] = (float) values.get(i).asDouble();
                }
                result.add(vector);
            }
            return result;
        } catch (IllegalStateException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new IllegalStateException("Không thể đọc phản hồi embedding từ Gemini", exception);
        }
    }

    private void requireApiKey() {
        if (apiKey.isBlank()) {
            throw new IllegalStateException("Thiếu cấu hình GEMINI_API_KEY để gọi Gemini Embedding API");
        }
    }
}
