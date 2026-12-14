package com.example.myfullstackapp.rag.service;

import com.example.myfullstackapp.entity.BlogPost;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeDocumentVersion;
import com.example.myfullstackapp.rag.domain.KnowledgeIndexingStatus;
import com.example.myfullstackapp.rag.domain.KnowledgeLanguage;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.domain.KnowledgeSourceType;
import com.example.myfullstackapp.rag.domain.KnowledgeVersionReviewStatus;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncJobResponse;
import com.example.myfullstackapp.rag.dto.KnowledgeSyncSummaryResponse;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentRepository;
import com.example.myfullstackapp.rag.repository.KnowledgeDocumentVersionRepository;
import com.example.myfullstackapp.rag.storage.DocumentStorageAdapter;
import com.example.myfullstackapp.rag.storage.StoredDocument;
import com.example.myfullstackapp.rag.storage.ValidatedUpload;
import com.example.myfullstackapp.repository.BlogPostRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class KnowledgeSyncService {
    private static final String SYSTEM_ACTOR = "system-sync@agritrace.local";
    static final String BLOG_SYSTEM_TITLE = "Cẩm Nang & Blog Nông Sản AgriTrace";
    static final String PRODUCT_SYSTEM_TITLE = "Hồ Sơ Canh Tác & Chứng Nhận Nông Sản AgriTrace";

    private final KnowledgeDocumentRepository documents;
    private final KnowledgeDocumentVersionRepository versions;
    private final DocumentStorageAdapter storage;
    private final KnowledgeIndexingService indexingService;
    private final BlogPostRepository blogPostRepository;
    private final ProductRepository productRepository;
    private final List<String> configuredSources;

    public KnowledgeSyncService(
            KnowledgeDocumentRepository documents,
            KnowledgeDocumentVersionRepository versions,
            DocumentStorageAdapter storage,
            KnowledgeIndexingService indexingService,
            String repositorySources) {
        this(documents, versions, storage, indexingService, null, null, repositorySources);
    }

    @Autowired
    public KnowledgeSyncService(
            KnowledgeDocumentRepository documents,
            KnowledgeDocumentVersionRepository versions,
            DocumentStorageAdapter storage,
            KnowledgeIndexingService indexingService,
            BlogPostRepository blogPostRepository,
            ProductRepository productRepository,
            @Value("${app.rag.repository-sources:../docs/AgriTrace_AI_Knowledge_Base.txt}") String repositorySources) {
        this.documents = documents;
        this.versions = versions;
        this.storage = storage;
        this.indexingService = indexingService;
        this.blogPostRepository = blogPostRepository;
        this.productRepository = productRepository;
        this.configuredSources = repositorySources == null || repositorySources.isBlank()
                ? List.of()
                : Arrays.stream(repositorySources.split(","))
                        .map(String::trim)
                        .filter(s -> !s.isBlank())
                        .toList();
    }

    @Transactional
    public KnowledgeSyncSummaryResponse syncRepositorySources(boolean triggerImmediately) {
        int checked = 0;
        int queued = 0;
        int skipped = 0;
        List<String> details = new ArrayList<>();
        List<UUID> jobIdsToTrigger = new ArrayList<>();

        for (String configuredPath : configuredSources) {
            Path resolved = resolveSourcePath(configuredPath);
            if (resolved == null || !Files.isRegularFile(resolved)) {
                details.add("Bỏ qua (không tìm thấy tệp): " + configuredPath);
                continue;
            }
            checked++;
            byte[] bytes = readFile(resolved);
            String filename = resolved.getFileName().toString();
            String title = buildTitleFromFilename(filename);
            boolean wasQueued = upsertAndQueueSource(
                    KnowledgeSourceType.REPOSITORY,
                    title,
                    "Đồng bộ tự động từ kho tài liệu nguồn: " + filename,
                    filename,
                    bytes,
                    KnowledgeIndexingService.JOB_TYPE_SYNC_REPOSITORY,
                    jobIdsToTrigger,
                    details);
            if (wasQueued) {
                queued++;
            } else {
                skipped++;
            }
        }

        if (triggerImmediately) {
            for (UUID jobId : jobIdsToTrigger) {
                indexingService.triggerAsync(jobId);
            }
        }
        return new KnowledgeSyncSummaryResponse(checked, queued, skipped, details);
    }

    @Transactional
    public KnowledgeSyncSummaryResponse syncSystemSources(boolean triggerImmediately) {
        int checked = 0;
        int queued = 0;
        int skipped = 0;
        List<String> details = new ArrayList<>();
        List<UUID> jobIdsToTrigger = new ArrayList<>();

        if (blogPostRepository != null) {
            List<BlogPost> activeBlogs = blogPostRepository.findByActiveTrueOrderByCreatedAtDesc().stream()
                    .sorted(Comparator.comparing(BlogPost::getId, Comparator.nullsLast(String::compareTo)))
                    .toList();
            if (!activeBlogs.isEmpty()) {
                checked++;
                byte[] blogBytes = buildBlogSnapshot(activeBlogs).getBytes(StandardCharsets.UTF_8);
                boolean wasQueued = upsertAndQueueSource(
                        KnowledgeSourceType.SYSTEM,
                        BLOG_SYSTEM_TITLE,
                        "Đồng bộ tự động các bài viết Blog/Cẩm nang đang hiển thị (" + activeBlogs.size() + " bài).",
                        "agritrace_system_blog_posts.txt",
                        blogBytes,
                        KnowledgeIndexingService.JOB_TYPE_SYNC_SYSTEM,
                        jobIdsToTrigger,
                        details);
                if (wasQueued) queued++;
                else skipped++;
            } else {
                details.add("Bỏ qua Blog: chưa có bài viết nào đang hoạt động.");
            }
        }

        if (productRepository != null) {
            List<Product> activeProducts = productRepository.findByActiveTrue().stream()
                    .sorted(Comparator.comparing(Product::getId, Comparator.nullsLast(String::compareTo)))
                    .toList();
            if (!activeProducts.isEmpty()) {
                checked++;
                byte[] productBytes = buildProductCultivationSnapshot(activeProducts).getBytes(StandardCharsets.UTF_8);
                boolean wasQueued = upsertAndQueueSource(
                        KnowledgeSourceType.SYSTEM,
                        PRODUCT_SYSTEM_TITLE,
                        "Đồng bộ tự động hồ sơ canh tác, bảo quản và chứng nhận nông sản (" + activeProducts.size()
                                + " sản phẩm; không chứa giá/tồn kho động).",
                        "agritrace_system_product_profiles.txt",
                        productBytes,
                        KnowledgeIndexingService.JOB_TYPE_SYNC_SYSTEM,
                        jobIdsToTrigger,
                        details);
                if (wasQueued) queued++;
                else skipped++;
            } else {
                details.add("Bỏ qua Sản phẩm: chưa có nông sản nào đang hoạt động.");
            }
        }

        if (triggerImmediately) {
            for (UUID jobId : jobIdsToTrigger) {
                indexingService.triggerAsync(jobId);
            }
        }
        return new KnowledgeSyncSummaryResponse(checked, queued, skipped, details);
    }

    private boolean upsertAndQueueSource(
            KnowledgeSourceType sourceType,
            String title,
            String description,
            String filename,
            byte[] bytes,
            String jobType,
            List<UUID> jobIdsToTrigger,
            List<String> details) {
        String sha256 = sha256(bytes);
        Optional<KnowledgeDocument> existingOpt = documents.findBySourceTypeAndTitleIgnoreCase(sourceType, title);

        if (existingOpt.isPresent()) {
            KnowledgeDocument existing = existingOpt.get();
            if (existing.getStatus() == KnowledgeDocumentStatus.ARCHIVED) {
                details.add("Đã lưu trữ (bỏ qua): " + title);
                return false;
            }
            List<KnowledgeDocumentVersion> existingVersions =
                    versions.findByDocumentIdOrderByVersionNumberDesc(existing.getId());
            if (!existingVersions.isEmpty()) {
                KnowledgeDocumentVersion latest = existingVersions.get(0);
                if (sha256.equalsIgnoreCase(latest.getSha256())
                        && (latest.getIndexingStatus() == KnowledgeIndexingStatus.INDEXED
                                || latest.getIndexingStatus() == KnowledgeIndexingStatus.PENDING
                                || latest.getIndexingStatus() == KnowledgeIndexingStatus.INDEXING)) {
                    details.add("Không đổi (bỏ qua): " + title);
                    return false;
                }
            }
            UUID newVersionId = UUID.randomUUID();
            ValidatedUpload upload = new ValidatedUpload(filename, mimeFor(filename), bytes, sha256);
            StoredDocument stored = storage.store(existing.getId(), newVersionId, upload);
            int nextVersionNumber = versions.countByDocumentId(existing.getId()) + 1;
            versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                    .id(newVersionId)
                    .document(existing)
                    .versionNumber(nextVersionNumber)
                    .originalFilename(filename)
                    .storageKey(stored.storageKey())
                    .mimeType(upload.mimeType())
                    .byteSize(upload.byteSize())
                    .sha256(sha256)
                    .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                    .reviewStatus(KnowledgeVersionReviewStatus.APPROVED)
                    .reviewedBy(SYSTEM_ACTOR)
                    .reviewedAt(Instant.now())
                    .createdBy(SYSTEM_ACTOR)
                    .build());
            existing.setDescription(description);
            if (existing.getStatus() != KnowledgeDocumentStatus.PUBLISHED) {
                existing.setStatus(KnowledgeDocumentStatus.APPROVED);
                existing.setReviewedAt(Instant.now());
                existing.setReviewedBy(SYSTEM_ACTOR);
            }
            documents.saveAndFlush(existing);
            KnowledgeSyncJobResponse job = indexingService.enqueueIndexing(existing.getId(), newVersionId, jobType);
            jobIdsToTrigger.add(job.id());
            details.add("Đã tạo phiên bản v" + nextVersionNumber + " và xếp hàng lập chỉ mục: " + title);
            return true;
        }

        UUID docId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        ValidatedUpload upload = new ValidatedUpload(filename, mimeFor(filename), bytes, sha256);
        StoredDocument stored = storage.store(docId, versionId, upload);
        KnowledgeDocument created = documents.saveAndFlush(KnowledgeDocument.builder()
                .id(docId)
                .title(title)
                .description(description)
                .sourceType(sourceType)
                .status(KnowledgeDocumentStatus.APPROVED)
                .sensitivity(KnowledgeSensitivity.PUBLIC)
                .allowExternalProcessing(true)
                .language(KnowledgeLanguage.VI)
                .allowedRoles(new LinkedHashSet<>())
                .createdBy(SYSTEM_ACTOR)
                .reviewedBy(SYSTEM_ACTOR)
                .reviewedAt(Instant.now())
                .build());
        versions.saveAndFlush(KnowledgeDocumentVersion.builder()
                .id(versionId)
                .document(created)
                .versionNumber(1)
                .originalFilename(filename)
                .storageKey(stored.storageKey())
                .mimeType(upload.mimeType())
                .byteSize(upload.byteSize())
                .sha256(sha256)
                .indexingStatus(KnowledgeIndexingStatus.UPLOADED)
                .reviewStatus(KnowledgeVersionReviewStatus.APPROVED)
                .reviewedBy(SYSTEM_ACTOR)
                .reviewedAt(Instant.now())
                .createdBy(SYSTEM_ACTOR)
                .build());
        KnowledgeSyncJobResponse job = indexingService.enqueueIndexing(created.getId(), versionId, jobType);
        jobIdsToTrigger.add(job.id());
        details.add("Đã tạo tài liệu mới và xếp hàng lập chỉ mục: " + title);
        return true;
    }

    private static String buildBlogSnapshot(List<BlogPost> posts) {
        StringBuilder sb = new StringBuilder();
        sb.append("# Cẩm Nang & Blog Nông Sản AgriTrace\n\n");
        for (BlogPost post : posts) {
            sb.append("## ").append(safe(post.getTitle())).append('\n');
            if (hasText(post.getCategoryLabel()) || hasText(post.getCategory())) {
                sb.append("- Chuyên mục: ")
                        .append(hasText(post.getCategoryLabel()) ? post.getCategoryLabel().trim() : post.getCategory().trim())
                        .append('\n');
            }
            if (hasText(post.getAuthor())) {
                sb.append("- Tác giả: ").append(post.getAuthor().trim()).append('\n');
            }
            if (hasText(post.getRelatedProductName())) {
                sb.append("- Nông sản liên quan: ").append(post.getRelatedProductName().trim()).append('\n');
            }
            if (hasText(post.getExcerpt())) {
                sb.append("- Tóm tắt: ").append(post.getExcerpt().trim()).append('\n');
            }
            if (hasText(post.getContent())) {
                sb.append('\n').append(post.getContent().trim()).append('\n');
            }
            sb.append('\n');
        }
        return sb.toString();
    }

    private static String buildProductCultivationSnapshot(List<Product> products) {
        StringBuilder sb = new StringBuilder();
        sb.append("# Hồ Sơ Canh Tác & Chứng Nhận Nông Sản AgriTrace\n");
        sb.append("Lưu ý: Tài liệu này chỉ chứa thông tin ổn định về nguồn gốc, chứng nhận, canh tác và bảo quản. ")
                .append("Giá bán và tồn kho luôn được tra cứu trực tiếp từ Live API.\n\n");
        for (Product product : products) {
            sb.append("## ").append(safe(product.getName())).append('\n');
            appendField(sb, "Danh mục", product.getCategoryCode());
            appendField(sb, "Xuất xứ", product.getOrigin());
            appendField(sb, "Nông trại", product.getFarm());
            appendField(sb, "Mã nông trại", product.getFarmCode());
            appendField(sb, "Chứng nhận", product.getCert());
            appendField(sb, "Mùa vụ / Thu hoạch", product.getHarvest());
            appendField(sb, "Quy trình canh tác", product.getCultivation());
            appendField(sb, "Kiểm soát BVTV", product.getPesticide());
            appendField(sb, "Quy cách đóng gói", product.getPackaging());
            appendField(sb, "Nhiệt độ bảo quản", product.getTemperature());
            appendField(sb, "Mô tả nông sản", product.getDescription());
            sb.append('\n');
        }
        return sb.toString();
    }

    private static void appendField(StringBuilder sb, String label, String value) {
        if (hasText(value)) {
            sb.append("- ").append(label).append(": ").append(value.trim()).append('\n');
        }
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static String safe(String value) {
        return hasText(value) ? value.trim() : "Không rõ";
    }

    private static Path resolveSourcePath(String configured) {
        Path direct = Path.of(configured).toAbsolutePath().normalize();
        if (Files.isRegularFile(direct)) return direct;
        if (configured.startsWith("../")) {
            Path fromRoot = Path.of(configured.substring(3)).toAbsolutePath().normalize();
            if (Files.isRegularFile(fromRoot)) return fromRoot;
        }
        return null;
    }

    private static String buildTitleFromFilename(String filename) {
        int dot = filename.lastIndexOf('.');
        String base = dot > 0 ? filename.substring(0, dot) : filename;
        return base.replace('_', ' ').replace('-', ' ').trim();
    }

    private static String mimeFor(String filename) {
        String lower = filename.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        return "text/plain";
    }

    private static byte[] readFile(Path path) {
        try {
            return Files.readAllBytes(path);
        } catch (IOException exception) {
            throw new IllegalStateException("Không thể đọc tệp nguồn repo: " + path, exception);
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 không khả dụng", exception);
        }
    }
}
