package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.BlogPost;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.BlogPostRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.text.Normalizer;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * Hybrid Knowledge RAG service combining PostgreSQL pgvector (768-dim cosine similarity)
 * with Vietnamese lexical fallback across FAQs, export knowledge, farming guides, live blog posts,
 * product cultivation guides, and Admin-managed custom FAQs.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RagKnowledgeService {

    public static final int EMBEDDING_DIM = 768;
    private static final Pattern DIACRITICS = Pattern.compile("\\p{InCombiningDiacriticalMarks}+");

    private final JdbcTemplate jdbcTemplate;
    private final BlogPostRepository blogPostRepository;
    private final ProductRepository productRepository;
    private final PlatformTransactionManager transactionManager;

    private final AtomicBoolean schemaReady = new AtomicBoolean(false);
    private volatile boolean pgvectorEnabled = false;

    public record RagDocumentView(
            String id,
            String sourceKey,
            String sourceType,
            String title,
            String url,
            String content,
            String contentHash,
            boolean embedded,
            boolean active,
            String updatedAt
    ) {}

    public record RagPendingEmbedding(
            String id,
            String sourceKey,
            String title,
            String content,
            String contentHash
    ) {}

    public record RagEmbeddingUpdate(
            String id,
            String contentHash,
            List<Double> embedding
    ) {}

    public record RagSearchMatch(
            String id,
            String sourceKey,
            String sourceType,
            String title,
            String url,
            String content,
            double score,
            boolean vectorMatched
    ) {}

    public record RagStats(
            boolean pgvectorEnabled,
            int embeddingDim,
            long totalDocuments,
            long embeddedDocuments,
            long pendingDocuments,
            Map<String, Long> bySourceType
    ) {}

    @EventListener(ApplicationReadyEvent.class)
    public void onStartup() {
        try {
            ensureSchemaAndSync();
        } catch (Exception ex) {
            log.warn("RAG knowledge initialization skipped/deferred: {}", ex.getMessage());
        }
    }

    public synchronized void ensureSchemaAndSync() {
        if (!ensureSchema()) return;
        if (countActiveDocuments() == 0) {
            syncAllSources();
        }
    }

    public synchronized boolean ensureSchema() {
        if (schemaReady.get()) return true;
        try {
            String dbProduct = jdbcTemplate.execute((Connection c) -> c.getMetaData().getDatabaseProductName());
            if (dbProduct == null || !dbProduct.toLowerCase(Locale.ROOT).contains("postgres")) {
                return false;
            }
            Boolean hasVectorExt = jdbcTemplate.queryForObject(
                    "SELECT EXISTS(SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
                    Boolean.class
            );
            if (!Boolean.TRUE.equals(hasVectorExt)) {
                log.warn("pgvector extension not available on current PostgreSQL instance");
                return false;
            }
            TransactionTemplate rwTx = new TransactionTemplate(transactionManager);
            rwTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            rwTx.setReadOnly(false);
            Boolean ok = rwTx.execute(status -> {
                Boolean installed = jdbcTemplate.queryForObject(
                        "SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'vector')",
                        Boolean.class
                );
                if (!Boolean.TRUE.equals(installed)) {
                    jdbcTemplate.execute("CREATE EXTENSION IF NOT EXISTS vector");
                }
                jdbcTemplate.execute("""
                    CREATE TABLE IF NOT EXISTS agri_rag_documents (
                        id VARCHAR(64) PRIMARY KEY,
                        source_key VARCHAR(160) UNIQUE NOT NULL,
                        source_type VARCHAR(32) NOT NULL,
                        title VARCHAR(255) NOT NULL,
                        url VARCHAR(255),
                        content TEXT NOT NULL,
                        content_hash VARCHAR(64) NOT NULL,
                        active BOOLEAN NOT NULL DEFAULT TRUE,
                        embedding vector(768),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                """);
                jdbcTemplate.execute("""
                    CREATE INDEX IF NOT EXISTS idx_agri_rag_active_type
                    ON agri_rag_documents (active, source_type)
                """);
                try {
                    jdbcTemplate.execute("""
                        CREATE INDEX IF NOT EXISTS idx_agri_rag_embedding_hnsw
                        ON agri_rag_documents USING hnsw (embedding vector_cosine_ops)
                    """);
                } catch (Exception indexEx) {
                    log.debug("HNSW index creation skipped: {}", indexEx.getMessage());
                }
                return true;
            });
            if (!Boolean.TRUE.equals(ok)) return false;
            pgvectorEnabled = true;
            schemaReady.set(true);
            return true;
        } catch (Exception ex) {
            log.warn("Could not initialize pgvector table agri_rag_documents: {}", ex.getMessage());
            return false;
        }
    }

    @Transactional
    public int syncAllSources() {
        if (!ensureSchema()) return 0;
        int synced = 0;

        for (SeedDoc doc : builtInKnowledgeDocs()) {
            upsertDocument(doc.sourceKey(), doc.sourceType(), doc.title(), doc.url(), doc.content());
            synced++;
        }

        List<BlogPost> posts = blogPostRepository.findAllByOrderByCreatedAtDesc();
        for (BlogPost post : posts) {
            if (Boolean.TRUE.equals(post.getActive())) {
                syncBlogPost(post);
                synced++;
            } else {
                deactivateBySourceKey("blog:" + post.getId());
            }
        }

        List<Product> products = productRepository.findByActiveTrue();
        for (Product product : products) {
            syncProductGuide(product);
            synced++;
        }
        return synced;
    }

    @Transactional
    public void syncBlogPost(BlogPost post) {
        if (post == null || post.getId() == null || !ensureSchema()) return;
        String sourceKey = "blog:" + post.getId();
        if (!Boolean.TRUE.equals(post.getActive())) {
            deactivateBySourceKey(sourceKey);
            return;
        }
        StringBuilder body = new StringBuilder();
        body.append("Chủ đề: ").append(safeText(post.getCategoryLabel(), post.getCategory())).append(". ");
        if (post.getRelatedProductName() != null && !post.getRelatedProductName().isBlank()) {
            body.append("Liên quan nông sản: ").append(post.getRelatedProductName().trim()).append(". ");
        }
        if (post.getExcerpt() != null && !post.getExcerpt().isBlank()) {
            body.append("Tóm tắt: ").append(post.getExcerpt().trim()).append(" ");
        }
        if (post.getContent() != null && !post.getContent().isBlank()) {
            String plain = post.getContent().replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
            body.append(plain.length() > 1800 ? plain.substring(0, 1800) + "..." : plain);
        }
        upsertDocument(sourceKey, "BLOG", post.getTitle(), "/blog", body.toString().trim());
    }

    @Transactional
    public void syncProductGuide(Product product) {
        if (product == null || product.getId() == null || !ensureSchema()) return;
        String sourceKey = "product:" + product.getId();
        if (!Boolean.TRUE.equals(product.getActive())) {
            deactivateBySourceKey(sourceKey);
            return;
        }
        StringBuilder body = new StringBuilder();
        body.append("Sản phẩm: ").append(safeText(product.getName(), "Nông sản")).append(". ");
        body.append("Nguồn gốc: ").append(safeText(product.getFarm(), product.getOrigin())).append(". ");
        body.append("Chứng nhận: ").append(safeText(product.getCert(), "VietGAP")).append(". ");
        if (product.getCultivation() != null && !product.getCultivation().isBlank()) {
            body.append("Quy trình canh tác: ").append(product.getCultivation().trim()).append(". ");
        }
        if (product.getPesticide() != null && !product.getPesticide().isBlank()) {
            body.append("Kiểm định BVTV: ").append(product.getPesticide().trim()).append(". ");
        }
        if (product.getTemperature() != null && !product.getTemperature().isBlank()) {
            body.append("Nhiệt độ bảo quản: ").append(product.getTemperature().trim()).append(". ");
        }
        if (product.getPackaging() != null && !product.getPackaging().isBlank()) {
            body.append("Quy cách đóng gói: ").append(product.getPackaging().trim()).append(". ");
        }
        if (product.getDescription() != null && !product.getDescription().isBlank()) {
            body.append("Mô tả: ").append(product.getDescription().trim());
        }
        upsertDocument(
                sourceKey,
                "PRODUCT_GUIDE",
                "Hướng dẫn & nguồn gốc " + product.getName(),
                "/products?search=" + product.getName(),
                body.toString().trim()
        );
    }

    @Transactional
    public RagDocumentView createOrUpdateAdminDocument(String title, String content, String url, String sourceType) {
        if (!ensureSchema()) {
            throw new IllegalStateException("Cơ sở dữ liệu hiện tại chưa bật pgvector.");
        }
        String cleanTitle = title == null ? "" : title.trim();
        String cleanContent = content == null ? "" : content.trim();
        if (cleanTitle.isBlank() || cleanContent.isBlank()) {
            throw new IllegalArgumentException("Tiêu đề và nội dung tài liệu tri thức không được để trống.");
        }
        String type = (sourceType == null || sourceType.isBlank()) ? "ADMIN_FAQ" : sourceType.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("ADMIN_FAQ", "FAQ", "KNOWLEDGE", "FARMING_TECH").contains(type)) {
            type = "ADMIN_FAQ";
        }
        String slugKey = "admin:" + normalizeVietnamese(cleanTitle)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-|-$", "");
        if (slugKey.equals("admin:") || slugKey.length() > 140) {
            slugKey = "admin:" + UUID.randomUUID().toString().substring(0, 12);
        }
        String id = upsertDocument(slugKey, type, cleanTitle, (url == null || url.isBlank()) ? "/faq" : url.trim(), cleanContent);
        return listAllDocuments().stream()
                .filter(d -> d.id().equals(id))
                .findFirst()
                .orElseThrow();
    }

    @Transactional
    public void deleteDocument(String id) {
        if (!ensureSchema()) return;
        int deleted = jdbcTemplate.update("DELETE FROM agri_rag_documents WHERE id = ?", id);
        if (deleted == 0) {
            throw new ResourceNotFoundException("Không tìm thấy tài liệu RAG: " + id);
        }
    }

    @Transactional
    public void deactivateBySourceKey(String sourceKey) {
        if (!ensureSchema() || sourceKey == null) return;
        jdbcTemplate.update(
                "UPDATE agri_rag_documents SET active = FALSE, updated_at = NOW() WHERE source_key = ?",
                sourceKey
        );
    }

    @Transactional(readOnly = true)
    public List<RagDocumentView> listAllDocuments() {
        if (!ensureSchema()) return List.of();
        return jdbcTemplate.query(
                """
                SELECT id, source_key, source_type, title, url, content, content_hash,
                       (embedding IS NOT NULL) AS embedded, active, to_char(updated_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS updated_at
                FROM agri_rag_documents
                WHERE active = TRUE
                ORDER BY CASE WHEN source_type = 'ADMIN_FAQ' THEN 0 ELSE 1 END, updated_at DESC, source_key ASC
                """,
                (rs, rowNum) -> new RagDocumentView(
                        rs.getString("id"),
                        rs.getString("source_key"),
                        rs.getString("source_type"),
                        rs.getString("title"),
                        rs.getString("url"),
                        rs.getString("content"),
                        rs.getString("content_hash"),
                        rs.getBoolean("embedded"),
                        rs.getBoolean("active"),
                        rs.getString("updated_at")
                )
        );
    }

    @Transactional(readOnly = true)
    public RagStats stats() {
        if (!ensureSchema()) {
            return new RagStats(false, EMBEDDING_DIM, 0, 0, 0, Map.of());
        }
        Long total = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM agri_rag_documents WHERE active = TRUE", Long.class);
        Long embedded = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM agri_rag_documents WHERE active = TRUE AND embedding IS NOT NULL", Long.class);
        Map<String, Long> byType = new LinkedHashMap<>();
        jdbcTemplate.query(
                "SELECT source_type, COUNT(*) AS cnt FROM agri_rag_documents WHERE active = TRUE GROUP BY source_type ORDER BY cnt DESC",
                rs -> {
                    byType.put(rs.getString("source_type"), rs.getLong("cnt"));
                }
        );
        long t = total != null ? total : 0L;
        long e = embedded != null ? embedded : 0L;
        return new RagStats(pgvectorEnabled, EMBEDDING_DIM, t, e, Math.max(0L, t - e), byType);
    }

    @Transactional(readOnly = true)
    public List<RagPendingEmbedding> listPendingEmbeddings(int limit) {
        if (!ensureSchema()) return List.of();
        int safeLimit = Math.min(Math.max(limit, 1), 50);
        return jdbcTemplate.query(
                """
                SELECT id, source_key, title, content, content_hash
                FROM agri_rag_documents
                WHERE active = TRUE AND embedding IS NULL
                ORDER BY updated_at DESC
                LIMIT ?
                """,
                (rs, rowNum) -> new RagPendingEmbedding(
                        rs.getString("id"),
                        rs.getString("source_key"),
                        rs.getString("title"),
                        rs.getString("content"),
                        rs.getString("content_hash")
                ),
                safeLimit
        );
    }

    @Transactional
    public int saveEmbeddings(List<RagEmbeddingUpdate> updates) {
        if (!ensureSchema() || updates == null || updates.isEmpty()) return 0;
        int saved = 0;
        for (RagEmbeddingUpdate u : updates) {
            if (u == null || u.id() == null || u.contentHash() == null || !isValidVector(u.embedding())) {
                continue;
            }
            String vectorLiteral = toVectorLiteral(u.embedding());
            int rows = jdbcTemplate.update(
                    """
                    UPDATE agri_rag_documents
                    SET embedding = CAST(? AS vector), updated_at = NOW()
                    WHERE id = ? AND content_hash = ? AND active = TRUE
                    """,
                    vectorLiteral, u.id(), u.contentHash()
            );
            saved += rows;
        }
        return saved;
    }

    @Transactional(readOnly = true)
    public List<RagSearchMatch> search(String query, List<Double> embedding, int topK) {
        if (!ensureSchema()) return List.of();
        int k = Math.min(Math.max(topK, 1), 10);
        String cleanQuery = query == null ? "" : query.trim();

        Map<String, RagSearchMatch> merged = new LinkedHashMap<>();

        if (pgvectorEnabled && isValidVector(embedding)) {
            String vectorLiteral = toVectorLiteral(embedding);
            List<RagSearchMatch> vectorHits = jdbcTemplate.query(
                    """
                    SELECT id, source_key, source_type, title, url, content,
                           GREATEST(0.0, 1.0 - (embedding <=> CAST(? AS vector))) AS cosine_sim
                    FROM agri_rag_documents
                    WHERE active = TRUE AND embedding IS NOT NULL
                    ORDER BY embedding <=> CAST(? AS vector) ASC
                    LIMIT ?
                    """,
                    (rs, rowNum) -> new RagSearchMatch(
                            rs.getString("id"),
                            rs.getString("source_key"),
                            rs.getString("source_type"),
                            rs.getString("title"),
                            rs.getString("url"),
                            rs.getString("content"),
                            rs.getDouble("cosine_sim"),
                            true
                    ),
                    vectorLiteral, vectorLiteral, Math.max(k * 2, 10)
            );
            for (RagSearchMatch hit : vectorHits) {
                double kwBoost = computeKeywordScore(cleanQuery, hit.title() + " " + hit.content());
                double hybrid = Math.min(1.0, (0.78 * hit.score()) + (0.22 * kwBoost));
                merged.put(hit.id(), new RagSearchMatch(
                        hit.id(), hit.sourceKey(), hit.sourceType(), hit.title(), hit.url(), hit.content(),
                        Math.round(hybrid * 1000.0) / 1000.0, true
                ));
            }
        }

        // Also score all active documents lexically (catches fresh un-embedded docs + boosts exact domain terms)
        if (!cleanQuery.isBlank()) {
            List<RagDocumentView> allActive = listAllDocuments();
            for (RagDocumentView doc : allActive) {
                double kw = computeKeywordScore(cleanQuery, doc.title() + " " + doc.content());
                if (kw <= 0.05 && merged.containsKey(doc.id())) continue;
                RagSearchMatch prev = merged.get(doc.id());
                if (prev == null) {
                    if (kw > 0.08 || !isValidVector(embedding)) {
                        merged.put(doc.id(), new RagSearchMatch(
                                doc.id(), doc.sourceKey(), doc.sourceType(), doc.title(), doc.url(), doc.content(),
                                Math.round(kw * 1000.0) / 1000.0, false
                        ));
                    }
                } else {
                    double boosted = Math.max(prev.score(), (0.72 * prev.score()) + (0.28 * kw));
                    merged.put(doc.id(), new RagSearchMatch(
                            prev.id(), prev.sourceKey(), prev.sourceType(), prev.title(), prev.url(), prev.content(),
                            Math.round(boosted * 1000.0) / 1000.0, prev.vectorMatched()
                    ));
                }
            }
        }

        return merged.values().stream()
                .sorted(Comparator.comparingDouble(RagSearchMatch::score).reversed())
                .limit(k)
                .toList();
    }

    private String upsertDocument(String sourceKey, String sourceType, String title, String url, String content) {
        String hash = sha256(title + "\n" + content);
        List<Map<String, Object>> existing = jdbcTemplate.queryForList(
                "SELECT id, content_hash FROM agri_rag_documents WHERE source_key = ?",
                sourceKey
        );
        if (existing.isEmpty()) {
            String id = "rag_" + UUID.nameUUIDFromBytes(sourceKey.getBytes(StandardCharsets.UTF_8)).toString().substring(0, 18);
            jdbcTemplate.update(
                    """
                    INSERT INTO agri_rag_documents (id, source_key, source_type, title, url, content, content_hash, active, embedding, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, NULL, NOW())
                    """,
                    id, sourceKey, sourceType, title, url, content, hash
            );
            return id;
        }
        String id = String.valueOf(existing.get(0).get("id"));
        String oldHash = String.valueOf(existing.get(0).get("content_hash"));
        if (!hash.equals(oldHash)) {
            jdbcTemplate.update(
                    """
                    UPDATE agri_rag_documents
                    SET source_type = ?, title = ?, url = ?, content = ?, content_hash = ?, active = TRUE, embedding = NULL, updated_at = NOW()
                    WHERE id = ?
                    """,
                    sourceType, title, url, content, hash, id
            );
        } else {
            jdbcTemplate.update(
                    """
                    UPDATE agri_rag_documents
                    SET source_type = ?, url = ?, active = TRUE
                    WHERE id = ?
                    """,
                    sourceType, url, id
            );
        }
        return id;
    }

    private long countActiveDocuments() {
        Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM agri_rag_documents WHERE active = TRUE", Long.class);
        return count != null ? count : 0L;
    }

    static boolean isValidVector(List<Double> values) {
        if (values == null || values.size() != EMBEDDING_DIM) return false;
        for (Double v : values) {
            if (v == null || v.isNaN() || v.isInfinite()) return false;
        }
        return true;
    }

    static String toVectorLiteral(List<Double> values) {
        StringBuilder sb = new StringBuilder(values.size() * 10);
        sb.append('[');
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(values.get(i));
        }
        sb.append(']');
        return sb.toString();
    }

    static double computeKeywordScore(String query, String docText) {
        String normQ = normalizeVietnamese(query);
        String normD = normalizeVietnamese(docText);
        if (normQ.isBlank() || normD.isBlank()) return 0.0;
        if (normD.contains(normQ) && normQ.length() >= 4) return 0.95;

        String[] rawTokens = normQ.split("[^a-z0-9]+");
        List<String> tokens = new ArrayList<>();
        Set<String> stopWords = Set.of("la", "gi", "co", "khong", "ko", "k", "duoc", "dc", "nhu", "the", "nao", "bao", "nhieu", "toi", "minh", "ban", "anh", "em", "cua", "cho", "va", "hay", "ve", "trong", "tai", "nay");
        for (String t : rawTokens) {
            if (t.length() >= 2 && !stopWords.contains(t)) {
                tokens.add(t);
            }
        }
        if (tokens.isEmpty()) return 0.0;

        int hits = 0;
        for (String token : tokens) {
            if (normD.contains(token)) hits++;
        }
        return (double) hits / tokens.size();
    }

    static String normalizeVietnamese(String input) {
        if (input == null) return "";
        String nfd = Normalizer.normalize(input, Normalizer.Form.NFD);
        return DIACRITICS.matcher(nfd)
                .replaceAll("")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .trim();
    }

    private static String sha256(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            return String.valueOf(input.hashCode());
        }
    }

    private static String safeText(String a, String b) {
        if (a != null && !a.isBlank()) return a.trim();
        if (b != null && !b.isBlank()) return b.trim();
        return "";
    }

    private record SeedDoc(String sourceKey, String sourceType, String title, String url, String content) {}

    private List<SeedDoc> builtInKnowledgeDocs() {
        return List.of(
                new SeedDoc(
                        "faq:warehouse-coldchain-fefo",
                        "FAQ",
                        "Nhiệt độ kho lạnh và quy tắc xuất kho FEFO trên AgriTrace",
                        "/traceability",
                        "Hệ thống Kho Lạnh AgriTrace chia nhiều phân vùng (CHILLED 2°C - 6°C, FROZEN, RECEIVING, QUARANTINE cách ly kiểm dịch) với cảm biến IoT giám sát nhiệt độ (chuẩn 2°C - 5°C) và độ ẩm (75% - 95%) liên tục; nếu vượt ngưỡng sẽ tự động bật cảnh báo rủi ro. Khi xuất bán hoặc giữ hàng cho đơn đặt mua, hệ thống áp dụng nghiêm ngặt quy tắc FEFO (First Expired, First Out — Hết hạn sớm xuất trước): ưu tiên trừ tồn ở các lô hàng đã duyệt (APPROVED), không bị giữ kiểm định và còn hạn sử dụng gần nhất trước, đồng thời tự động loại khỏi kệ bán bất kỳ lô nào quá hạn sử dụng hoặc đang bị giữ kiểm dịch."
                ),
                new SeedDoc(
                        "faq:cold-chain-shipping",
                        "FAQ",
                        "Chuỗi lạnh AgriCold-Chain 2°C - 5°C & Phí ship / Khung giờ giao hàng",
                        "/faq",
                        "100% rau củ quả sau thu hái tại Đà Lạt, Mộc Châu được đóng gói bằng màng thở sinh học vi lỗ và vận chuyển bằng xe lạnh chuyên dụng AgriCold-Chain 2°C - 5°C, độ ẩm 85% - 95% có cảm biến IoT theo dõi thời gian thực. Phí ship xe lạnh tiêu chuẩn 25.000đ/đơn; miễn phí vận chuyển (Freeship) cho đơn từ 150.000đ hoặc khi áp mã FREESHIP/FREESHIP25 hợp lệ trong Kho Voucher. 3 khung giờ giao: Giao Hỏa Tốc 24H, Giờ Hành Chính (08:00 - 17:00), và Ngoài Giờ Hành Chính (sau 17:30 tối)."
                ),
                new SeedDoc(
                        "faq:return-refund-24h",
                        "FAQ",
                        "Chính sách Đổi trả 1-đổi-1 & Hoàn tiền 100% trong 24H",
                        "/faq",
                        "AgriTrace áp dụng chính sách Đổi trả 1-đổi-1 miễn phí hoặc Hoàn tiền 100% trong vòng 24 giờ kể từ lúc nhận hàng nếu nông sản dập nát, úng hỏng, sai loại hoặc lỗi chuỗi lạnh (khách không cần trả lại hàng hỏng). Khách được đồng kiểm với tài xế khi nhận. Quy trình khiếu nại: chụp ảnh mở thùng, vào Đơn Mua chọn Khiếu nại / Hoàn tiền để AI Vision hỗ trợ kiểm tra nhanh và hoàn tiền qua VietQR trong 2 giờ làm việc, hoặc gọi Hotline 1900 888 666."
                ),
                new SeedDoc(
                        "faq:qr-traceability-gs1",
                        "FAQ",
                        "Truy xuất nguồn gốc mã QR chuẩn GS1 & Xác minh VietGAP / GlobalGAP",
                        "/traceability",
                        "Mỗi lô nông sản trên AgriTrace đều có mã QR chuẩn GS1 (/traceability) hiển thị minh bạch: tên nông trại & mã số vùng trồng, chứng nhận VietGAP/GlobalGAP còn hiệu lực do Admin duyệt, nhật ký gieo trồng - chăm sóc - thu hoạch, kết quả kiểm nghiệm dư lượng BVTV = 0 (NIFC / Quatest 1), thời điểm nhập/xuất kho lạnh FEFO và biểu đồ nhiệt độ 2°C - 5°C suốt vận chuyển."
                ),
                new SeedDoc(
                        "faq:payment-payos-cod",
                        "FAQ",
                        "Thanh toán PayOS VietQR 24/7 và Tiền mặt khi nhận hàng (COD)",
                        "/cart",
                        "AgriTrace hỗ trợ 2 hình thức thanh toán: (1) Chuyển khoản PayOS VietQR 24/7 — quét mã qua mọi app ngân hàng, hệ thống tự động xác nhận sau ~2 giây và giữ hàng tạm trong kho lạnh tối đa 30 phút; quá 30 phút chưa thanh toán mã QR sẽ hết hạn và tự giải phóng tồn kho. (2) Thanh toán tiền mặt khi nhận hàng (COD) — kiểm tra độ tươi ngon trước khi trả tiền mặt cho tài xế xe lạnh."
                ),
                new SeedDoc(
                        "faq:agriclub-loyalty-voucher",
                        "FAQ",
                        "Chương trình Hội viên AgriClub, Tích điểm & Sử dụng Voucher",
                        "/loyalty",
                        "Khách hàng tích điểm AgriClub tự động theo công thức: mỗi 10.000đ giá trị nông sản đã thanh toán (không tính phí ship) = 1 điểm cơ bản nhân hệ số hạng, cộng thưởng +20 điểm khi đánh giá đơn hàng thành công (1 lần/đơn). 4 hạng tiếng Anh chuẩn: BRONZE (từ 0đ, x1.0 điểm), SILVER (từ 1.000.000đ, x1.2 điểm), GOLD (từ 3.000.000đ, x1.5 điểm), DIAMOND (từ 7.000.000đ, x2.0 điểm). Điểm dùng để đổi gói quà/voucher do Admin quản lý tại /loyalty. Mỗi đơn được áp tối đa 1 mã giảm giá + 1 mã Freeship."
                ),
                new SeedDoc(
                        "faq:order-workflow-4-actors",
                        "FAQ",
                        "Quy trình 4-5 vai trò liên thông và Kênh Chat hỗ trợ AgriTrace",
                        "/contact",
                        "Chuỗi cung ứng AgriTrace gồm: Farmer (tạo lô thu hoạch, ghi nhật ký) -> Admin (kiểm định chứng nhận, duyệt lô xuất kho) -> Distributor (nhận hàng tại vườn chở xe lạnh) -> Warehouse (nhập kho lạnh, điều phối xuất FEFO) -> Customer (mua hàng, truy xuất QR, đánh giá). Trong Đơn Mua có kênh chat riêng 2 bên Khách với Nhà vườn và Khách với Tài xế, kèm nút Liên hệ Admin hoặc Báo cáo đoạn chat khi cần khiếu nại. Hotline CSKH: 1900 888 666 (07:00 - 21:00)."
                ),
                new SeedDoc(
                        "knowledge:msvt-export",
                        "KNOWLEDGE",
                        "Mã Số Vùng Trồng (MSVT) & Xuất khẩu nông sản chính ngạch",
                        "/knowledge",
                        "Mã Số Vùng Trồng (MSVT) là điều kiện bắt buộc để xuất khẩu sầu riêng, thanh long, xoài chính ngạch sang Trung Quốc, EU, Mỹ. Quy định vùng trồng tập trung tối thiểu 10ha, phải ghi nhật ký canh tác điện tử về thuốc BVTV trong danh mục cho phép và gắn mã QR truy xuất lô hàng phục vụ kiểm tra hải quan."
                ),
                new SeedDoc(
                        "knowledge:globalgap-haccp-eu",
                        "KNOWLEDGE",
                        "Tiêu chuẩn GlobalGAP, HACCP và Kiểm dịch thực vật xuất khẩu EU/Mỹ/Nhật",
                        "/knowledge",
                        "Xuất khẩu sang EU yêu cầu chứng nhận GlobalGAP (kiểm soát đất/nước không nhiễm kim loại nặng Chì, Cadimi, giới hạn dư lượng MRL) và nhà đóng gói chuẩn HACCP khử trùng bằng Ozone sinh học, duy trì chuỗi lạnh từ lúc cắt cuống. Xuất sang Mỹ, Úc, Nhật Bản áp dụng xử lý nhiệt hơi nước nóng (VHT) hoặc chiếu xạ gamma diệt trừ ruồi đục quả mà vẫn giữ độ brix, kết hợp cảm biến IoT & túi hút Ethylene/màng MAP cho container biển 15-25 ngày."
                ),
                new SeedDoc(
                        "knowledge:tips-fruit-freshness",
                        "KNOWLEDGE",
                        "Mẹo phân biệt trái cây chín tự nhiên với trái cây ngâm thuốc ép chín",
                        "/knowledge?tab=tips",
                        "Trái cây chín tự nhiên cuống còn tươi và có mùi thơm dịu ở cuống/đáy quả, màu vỏ loang tự nhiên theo vệt nắng. Ngược lại trái cây dùng thuốc ép chín thường cuống khô héo/thâm đen, không có mùi thơm tự nhiên, màu vàng đều bất thường nhưng bên trong ruột bị sượng."
                ),
                new SeedDoc(
                        "knowledge:tips-leafy-storage",
                        "KNOWLEDGE",
                        "Bí quyết bảo quản rau ăn lá tươi giòn đến 10 ngày trong tủ lạnh",
                        "/knowledge?tab=tips",
                        "Để giữ rau ăn lá (xà lách, cải xoăn Kale) tươi giòn tới 10 ngày: không rửa rau trước khi cho vào tủ lạnh, nhặt bỏ lá dập úa, lót khăn giấy ăn hút ẩm ở đáy hộp kín và trên mặt rau, bảo quản ở ngăn mát 4°C - 8°C và tránh đặt sát họng gió lạnh gây đóng đá làm nhũn cuống."
                ),
                new SeedDoc(
                        "farming:kale-lettuce-hydroponic",
                        "FARMING_TECH",
                        "Kỹ thuật trồng Xà lách & Cải Xoăn Kale thủy canh hồi lưu NFT chuẩn VietGAP",
                        "/farming-techniques",
                        "Rau ăn lá Đà Lạt trồng trên giàn thủy canh màng mỏng dinh dưỡng NFT trong 35-45 ngày ở 18°C - 25°C, hồi lưu 15 phút/lần. Kiểm soát nồng độ dinh dưỡng EC 1.2 - 1.6 mS/cm và pH 5.8 - 6.5, bẫy sâu sinh học màu vàng, xả nước sạch 48 giờ trước thu hoạch để giảm nitrat và chuyển kho mát 5°C ngay sau thu hái."
                ),
                new SeedDoc(
                        "farming:cam-sanh-ham-yen",
                        "FARMING_TECH",
                        "Quy trình chăm sóc Cam Sành Hàm Yên chính vụ chuẩn VietGAP",
                        "/farming-techniques",
                        "Cam Sành Hàm Yên (Tuyên Quang) chu kỳ 8-9 tháng ở 23°C - 32°C, tưới nhỏ giọt: tỉa cành xiết nước 20 ngày kích thích hoa, bón phân chuồng hoai ủ nấm Trichoderma, phun vi lượng Bo-Canxi và chế phẩm thảo mộc, bọc trái chống côn trùng, bổ sung Kali hữu cơ/đạm cá giúp tép cam giòn ngọt, thu hoạch khi độ Brix đạt trên 10.5%."
                ),
                new SeedDoc(
                        "farming:bo-sap-034-globalgap",
                        "FARMING_TECH",
                        "Kỹ thuật trồng Bơ Sáp 034 đạt chuẩn GlobalGAP tại Tây Nguyên",
                        "/farming-techniques",
                        "Bơ Sáp 034 Tây Nguyên (Đắk Lắk) chu kỳ 6-7 tháng ở 20°C - 30°C: phục hồi sau vụ bằng tinh vôi sinh học, phòng nấm Phytophthora gây thối rễ, thụ phấn bằng ong tự nhiên (không phun hóa học khi nở hoa), bón hữu cơ khoáng giàu Magie và Kẽm cho cơm bơ dẻo béo, thu hái khi vỏ xanh sẫm đốm sao vàng size A (3 quả/kg) và bọc xốp lưới."
                )
        );
    }
}
