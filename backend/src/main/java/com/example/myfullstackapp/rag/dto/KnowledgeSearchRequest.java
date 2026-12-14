package com.example.myfullstackapp.rag.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record KnowledgeSearchRequest(
        @NotBlank(message = "Vui lòng nhập nội dung tìm kiếm")
        @Size(max = 1000, message = "Câu truy vấn tối đa 1000 ký tự")
        String query,
        @Min(1) @Max(10) Integer topK) {}
