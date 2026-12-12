package com.example.myfullstackapp.rag.embedding;

import com.example.myfullstackapp.rag.domain.KnowledgeDocument;
import com.example.myfullstackapp.rag.domain.KnowledgeEmbeddingProfile;
import com.example.myfullstackapp.rag.domain.KnowledgeSensitivity;
import com.example.myfullstackapp.rag.repository.KnowledgeEmbeddingProfileRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class EmbeddingPolicyRouter {
    private final KnowledgeEmbeddingProfileRepository profiles;

    public KnowledgeEmbeddingProfile selectProfile(KnowledgeDocument document) {
        if (document == null || document.getSensitivity() == null) {
            throw new EmbeddingPolicyException("Thiếu thông tin phân loại tài liệu để chọn embedding profile");
        }
        boolean externalAllowed = isExternalProcessingAllowed(document);
        if (externalAllowed) {
            return profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(true)
                    .or(() -> profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(false))
                    .orElseThrow(() -> new EmbeddingPolicyException(
                            "Chưa có embedding profile nào đang hoạt động cho tài liệu công khai/nội bộ"));
        }
        return profiles.findFirstByActiveTrueAndExternalProcessingOrderByCreatedAtAsc(false)
                .orElseThrow(() -> new EmbeddingPolicyException(
                        "Tài liệu RESTRICTED hoặc INTERNAL không cho phép xử lý ngoài; cần cấu hình local embedding profile trước khi lập chỉ mục"));
    }

    public static boolean isExternalProcessingAllowed(KnowledgeDocument document) {
        if (document.getSensitivity() == KnowledgeSensitivity.PUBLIC) {
            return true;
        }
        if (document.getSensitivity() == KnowledgeSensitivity.INTERNAL) {
            return document.isAllowExternalProcessing();
        }
        return false;
    }
}
