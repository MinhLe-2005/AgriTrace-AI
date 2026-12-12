package com.example.myfullstackapp.service;

import com.example.myfullstackapp.repository.BlogPostRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@ExtendWith(MockitoExtension.class)
class RagKnowledgeServiceTest {

    @Mock private JdbcTemplate jdbcTemplate;
    @Mock private BlogPostRepository blogPostRepository;
    @Mock private ProductRepository productRepository;

    @Test
    void vectorValidationAndFormattingMatchPgvectorDim() {
        List<Double> valid = new ArrayList<>();
        for (int i = 0; i < RagKnowledgeService.EMBEDDING_DIM; i++) {
            valid.add(i * 0.001);
        }
        assertTrue(RagKnowledgeService.isValidVector(valid));
        String literal = RagKnowledgeService.toVectorLiteral(valid);
        assertTrue(literal.startsWith("[0.0,0.001,"));
        assertTrue(literal.endsWith("]"));

        assertFalse(RagKnowledgeService.isValidVector(List.of(0.1, 0.2)));
        assertFalse(RagKnowledgeService.isValidVector(null));
    }

    @Test
    void vietnameseKeywordScoreHandlesAccentsAndStopWords() {
        double score = RagKnowledgeService.computeKeywordScore(
                "chinh sach doi tra 1 doi 1 trong 24h",
                "Chính sách Đổi trả 1-đổi-1 miễn phí trong vòng 24 giờ kể từ lúc nhận hàng"
        );
        assertTrue(score > 0.6, "Expected strong lexical match for accent-folded Vietnamese query");

        double irrelevant = RagKnowledgeService.computeKeywordScore(
                "thoi tiet ha noi hom nay",
                "Kỹ thuật trồng Cải Xoăn Kale thủy canh NFT"
        );
        assertEquals(0.0, irrelevant, 0.001);
    }
}
