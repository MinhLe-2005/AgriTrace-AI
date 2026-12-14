package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.LotDefectMessage;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.LotDefectMessageRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.service.FarmerOwnershipResolver;
import com.example.myfullstackapp.service.FarmerBatchEventStream;
import com.example.myfullstackapp.service.FarmerMediaStorageService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/defect-chat")
public class LotDefectChatController {

    private final LotDefectMessageRepository messageRepository;
    private final HarvestLotRepository harvestLotRepository;
    private final UserRepository userRepository;
    private final FarmerOwnershipResolver ownershipResolver;
    private final FarmerMediaStorageService mediaStorageService;
    private final FarmerBatchEventStream batchEventStream;
    private final ObjectMapper objectMapper;

    public LotDefectChatController(
            LotDefectMessageRepository messageRepository,
            HarvestLotRepository harvestLotRepository,
            UserRepository userRepository,
            FarmerOwnershipResolver ownershipResolver,
            FarmerMediaStorageService mediaStorageService,
            FarmerBatchEventStream batchEventStream,
            ObjectMapper objectMapper) {
        this.messageRepository = messageRepository;
        this.harvestLotRepository = harvestLotRepository;
        this.userRepository = userRepository;
        this.ownershipResolver = ownershipResolver;
        this.mediaStorageService = mediaStorageService;
        this.batchEventStream = batchEventStream;
        this.objectMapper = objectMapper;
    }

    public record DefectChatMessageView(
            UUID id,
            String lotCode,
            UUID warehouseId,
            String senderRole,
            String senderName,
            String message,
            List<String> imageUrls,
            LocalDateTime createdAt) {}

    public record SendDefectChatMessageRequest(
            String message,
            List<String> imageUrls,
            UUID warehouseId) {}

    @GetMapping("/{lotCode}/messages")
    @PreAuthorize("hasAnyRole('FARMER','WAREHOUSE','ADMIN','STAFF','MANAGER')")
    public ResponseEntity<ApiResponse<List<DefectChatMessageView>>> listMessages(
            @PathVariable String lotCode,
            Authentication auth) {
        HarvestLot lot = harvestLotRepository.findByCodeIgnoreCase(lotCode.trim()).orElse(null);
        if (lot == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(ApiResponse.error("Không tìm thấy lô " + lotCode));
        }
        if (!canAccessLotChat(lot, auth)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(ApiResponse.error("Bạn không có quyền xem trao đổi đối soát của lô này."));
        }
        List<DefectChatMessageView> views = messageRepository
                .findByLotCodeIgnoreCaseOrderByCreatedAtAsc(lot.getCode())
                .stream()
                .map(this::toView)
                .toList();
        return ResponseEntity.ok(ApiResponse.ok("Defect chat messages retrieved", views));
    }

    @PostMapping("/{lotCode}/messages")
    @PreAuthorize("hasAnyRole('FARMER','WAREHOUSE','ADMIN','STAFF','MANAGER')")
    @Transactional
    public ResponseEntity<ApiResponse<DefectChatMessageView>> sendMessage(
            @PathVariable String lotCode,
            @RequestBody SendDefectChatMessageRequest req,
            Authentication auth) {
        HarvestLot lot = harvestLotRepository.findByCodeIgnoreCase(lotCode.trim()).orElse(null);
        if (lot == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(ApiResponse.error("Không tìm thấy lô " + lotCode));
        }
        if (!canAccessLotChat(lot, auth)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(ApiResponse.error("Bạn không có quyền gửi trao đổi đối soát cho lô này."));
        }

        String text = req != null && req.message() != null ? req.message().trim() : "";
        List<String> cleanImages = sanitizeImageUrls(req != null ? req.imageUrls() : null);
        if (text.isBlank() && cleanImages.isEmpty()) {
            return ResponseEntity.badRequest()
                    .body(ApiResponse.error("Vui lòng nhập nội dung hoặc đính kèm ít nhất 1 ảnh bằng chứng."));
        }
        if (text.length() > 2000) {
            return ResponseEntity.badRequest()
                    .body(ApiResponse.error("Nội dung trao đổi tối đa 2.000 ký tự."));
        }

        String senderRole = resolveSenderRole(auth, lot);
        String principal = auth != null ? auth.getName() : "system";
        User user = resolveUser(principal);
        String senderName =
                user != null && user.getFullName() != null && !user.getFullName().isBlank()
                        ? user.getFullName().trim()
                        : ("FARMER".equals(senderRole) ? "Nông trại" : "Thủ kho");

        LotDefectMessage entity = new LotDefectMessage();
        entity.setLotCode(lot.getCode());
        entity.setWarehouseId(req != null ? req.warehouseId() : null);
        entity.setSenderRole(senderRole);
        entity.setSenderId(user != null ? user.getId().toString() : principal);
        entity.setSenderName(senderName);
        entity.setMessage(text.isBlank() ? null : text);
        entity.setImageUrlsJson(serializeImageUrls(cleanImages));
        entity.setCreatedAt(LocalDateTime.now());

        LotDefectMessage saved = messageRepository.save(entity);

        String preview = !text.isBlank() ? text : ("Đã gửi " + cleanImages.size() + " ảnh bằng chứng");
        if (batchEventStream != null) {
            batchEventStream.broadcastBatchChanged(
                    lot,
                    "DEFECT_CHAT_MESSAGE",
                    senderName + " trao đổi đối soát lô " + lot.getCode() + ": " + preview,
                    senderRole);
        }

        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok("Đã gửi trao đổi đối soát", toView(saved)));
    }

    @PostMapping(value = "/upload-image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasAnyRole('FARMER','WAREHOUSE','ADMIN','STAFF','MANAGER')")
    public ResponseEntity<ApiResponse<FarmerMediaStorageService.StoredMediaResult>> uploadImage(
            @RequestParam("file") MultipartFile file,
            Authentication auth) {
        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Vui lòng chọn ảnh bằng chứng."));
        }
        try {
            String actor = auth != null ? auth.getName() : "defect-chat";
            var result = mediaStorageService.storeImage(file, actor, "defect-chat");
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(ApiResponse.ok("Đã tải ảnh bằng chứng lên thành công", result));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(ApiResponse.error(ex.getMessage()));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(ApiResponse.error("Không thể lưu ảnh bằng chứng: " + ex.getMessage()));
        }
    }

    private boolean canAccessLotChat(HarvestLot lot, Authentication auth) {
        if (auth == null) {
            return false;
        }
        if (hasAnyAuthority(auth, "ROLE_ADMIN", "ROLE_WAREHOUSE", "ROLE_STAFF", "ROLE_MANAGER")) {
            return true;
        }
        return ownershipResolver.canModifyOwnedResource(lot.getOwnerId());
    }

    private String resolveSenderRole(Authentication auth, HarvestLot lot) {
        if (hasAnyAuthority(auth, "ROLE_WAREHOUSE", "ROLE_STAFF", "ROLE_MANAGER")) {
            return "WAREHOUSE";
        }
        if (hasAnyAuthority(auth, "ROLE_FARMER")
                && !hasAnyAuthority(auth, "ROLE_ADMIN")
                && ownershipResolver.canModifyOwnedResource(lot.getOwnerId())) {
            return "FARMER";
        }
        if (hasAnyAuthority(auth, "ROLE_ADMIN")) {
            return "WAREHOUSE";
        }
        return "FARMER";
    }

    private boolean hasAnyAuthority(Authentication auth, String... targets) {
        if (auth == null || auth.getAuthorities() == null) {
            return false;
        }
        for (GrantedAuthority ga : auth.getAuthorities()) {
            String role = ga.getAuthority();
            for (String t : targets) {
                if (t.equalsIgnoreCase(role)) {
                    return true;
                }
            }
        }
        return false;
    }

    private User resolveUser(String principal) {
        if (principal == null || principal.isBlank()) {
            return null;
        }
        return userRepository
                .findByEmailIgnoreCase(principal)
                .or(() -> userRepository.findByUsernameIgnoreCase(principal))
                .orElse(null);
    }

    private List<String> sanitizeImageUrls(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (String url : raw) {
            if (url == null) continue;
            String trimmed = url.trim();
            if (trimmed.isEmpty() || trimmed.length() > 1000) continue;
            String lower = trimmed.toLowerCase(Locale.ROOT);
            if (lower.startsWith("/uploads/")
                    || lower.startsWith("/api/")
                    || lower.startsWith("http://")
                    || lower.startsWith("https://")) {
                out.add(trimmed);
                if (out.size() >= 6) break;
            }
        }
        return out;
    }

    private String serializeImageUrls(List<String> urls) {
        if (urls == null || urls.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(urls);
        } catch (Exception ex) {
            return null;
        }
    }

    private List<String> parseImageUrls(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            List<String> parsed = objectMapper.readValue(json, new TypeReference<List<String>>() {});
            return parsed == null
                    ? List.of()
                    : parsed.stream().filter(Objects::nonNull).filter(s -> !s.isBlank()).toList();
        } catch (Exception ex) {
            return List.of();
        }
    }

    private DefectChatMessageView toView(LotDefectMessage m) {
        return new DefectChatMessageView(
                m.getId(),
                m.getLotCode(),
                m.getWarehouseId(),
                m.getSenderRole(),
                m.getSenderName(),
                m.getMessage(),
                parseImageUrls(m.getImageUrlsJson()),
                m.getCreatedAt());
    }
}
