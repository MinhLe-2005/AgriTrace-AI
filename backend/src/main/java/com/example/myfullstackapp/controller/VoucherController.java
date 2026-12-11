package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.voucher.CreateVoucherRequest;
import com.example.myfullstackapp.entity.Voucher;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.VoucherRepository;
import com.example.myfullstackapp.service.LoyaltyService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/v1/vouchers")
@RequiredArgsConstructor
public class VoucherController {

    private final VoucherRepository voucherRepository;
    private final OrderRepository orderRepository;
    private final LoyaltyService loyaltyService;

    @GetMapping
    public ResponseEntity<List<Voucher>> getActiveVouchers(
            @RequestParam(required = false) String email,
            Authentication authentication
    ) {
        String resolvedEmail = resolveOptionalEmail(email, authentication);
        Map<String, Voucher> result = new LinkedHashMap<>();
        for (Voucher v : voucherRepository.findByActiveTrueAndOwnerEmailIsNull()) {
            result.put(v.getCode().toUpperCase(), v);
        }
        if (resolvedEmail != null && !resolvedEmail.isBlank()) {
            for (Voucher v : voucherRepository.findByActiveTrueAndOwnerEmailIgnoreCase(resolvedEmail)) {
                result.put(v.getCode().toUpperCase(), v);
            }
        }
        return ResponseEntity.ok(new ArrayList<>(result.values()));
    }

    @GetMapping("/wallet")
    public ResponseEntity<List<Voucher>> getWalletVouchers(
            @RequestParam(required = false) String email,
            Authentication authentication
    ) {
        String resolvedEmail = resolveOptionalEmail(email, authentication);
        if (resolvedEmail == null || resolvedEmail.isBlank()) {
            return ResponseEntity.ok(List.of());
        }
        return ResponseEntity.ok(loyaltyService.getWalletVouchers(resolvedEmail));
    }

    @PostMapping("/save")
    public ResponseEntity<Voucher> saveVoucherToWallet(
            @RequestBody Map<String, String> body,
            Authentication authentication
    ) {
        String code = body != null ? body.get("code") : null;
        String requestedEmail = body != null ? body.get("email") : null;
        String resolvedEmail = resolveOptionalEmail(requestedEmail, authentication);
        if (resolvedEmail == null || resolvedEmail.isBlank()) {
            throw new IllegalArgumentException("Vui lòng đăng nhập để lưu voucher vào ví");
        }
        Voucher saved = loyaltyService.saveVoucherToWallet(resolvedEmail, code);
        return ResponseEntity.ok(saved);
    }

    private String resolveOptionalEmail(String requestedEmail, Authentication authentication) {
        if (authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equalsIgnoreCase(authentication.getName())) {
            String own = authentication.getName();
            if (requestedEmail == null || requestedEmail.isBlank() || requestedEmail.trim().equalsIgnoreCase(own)) {
                return own;
            }
            boolean admin = authentication.getAuthorities().stream()
                    .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
            return admin ? requestedEmail.trim() : own;
        }
        return (requestedEmail != null && !requestedEmail.isBlank()) ? requestedEmail.trim() : null;
    }

    @GetMapping("/all")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<List<Voucher>> getAllVouchers() {
        return ResponseEntity.ok(voucherRepository.findAll());
    }

    @GetMapping("/used")
    public ResponseEntity<List<String>> getUsedVouchers(@RequestParam(required = false) String email) {
        if (email == null || email.isBlank()) {
            return ResponseEntity.ok(List.of());
        }
        List<String> rawStrings = orderRepository.findUsedVoucherStringsByUser(email.trim());
        java.util.Set<String> codes = new java.util.LinkedHashSet<>();
        for (String raw : rawStrings) {
            if (raw == null || raw.isBlank()) continue;
            for (String part : raw.toUpperCase().split("[+,;]")) {
                String token = part.trim();
                int parenIdx = token.indexOf('(');
                if (parenIdx > 0) {
                    token = token.substring(0, parenIdx).trim();
                }
                if (token.length() >= 3) {
                    codes.add(token);
                }
            }
        }
        return ResponseEntity.ok(new java.util.ArrayList<>(codes));
    }

    @GetMapping("/{code}")
    public ResponseEntity<Voucher> getVoucherByCode(@PathVariable String code) {
        return voucherRepository.findByCodeIgnoreCaseAndActiveTrue(code)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Voucher> createVoucher(@Valid @RequestBody CreateVoucherRequest req) {
        String code = req.getCode().trim().toUpperCase();
        if (voucherRepository.existsByCodeIgnoreCase(code)) {
            throw new ConflictException("Mã voucher [" + code + "] đã tồn tại");
        }
        String discount = req.getDiscount().trim();
        LoyaltyService.validateDiscountFormat(discount);
        Voucher voucher = Voucher.builder()
                .code(code)
                .title(req.getTitle().trim())
                .description(req.getDescription())
                .badge(req.getBadge())
                .badgeColor(req.getBadgeColor() == null || req.getBadgeColor().isBlank()
                        ? "bg-emerald-100 text-emerald-800" : req.getBadgeColor())
                .discount(discount)
                .minOrder(req.getMinOrder())
                .minTier(LoyaltyService.normalizeTier(req.getMinTier()))
                .exp(req.getExp())
                .active(req.getActive() == null || req.getActive())
                .build();
        return ResponseEntity.ok(voucherRepository.save(voucher));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Voucher> updateVoucher(@PathVariable Long id, @Valid @RequestBody CreateVoucherRequest req) {
        Voucher existing = voucherRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy voucher ID: " + id));
        String code = req.getCode().trim().toUpperCase();
        voucherRepository.findByCodeIgnoreCase(code)
                .filter(other -> !other.getId().equals(id))
                .ifPresent(other -> {
                    throw new ConflictException("Mã voucher [" + code + "] đã tồn tại");
                });
        String discount = req.getDiscount().trim();
        LoyaltyService.validateDiscountFormat(discount);

        existing.setCode(code);
        existing.setTitle(req.getTitle().trim());
        existing.setDescription(req.getDescription());
        if (req.getBadge() != null && !req.getBadge().isBlank()) {
            existing.setBadge(req.getBadge());
        }
        existing.setDiscount(discount);
        existing.setMinOrder(req.getMinOrder());
        existing.setMinTier(LoyaltyService.normalizeTier(req.getMinTier()));
        existing.setExp(req.getExp());
        if (req.getActive() != null) {
            existing.setActive(req.getActive());
        }
        return ResponseEntity.ok(voucherRepository.save(existing));
    }

    @PatchMapping("/{id}/toggle")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Voucher> toggleVoucher(@PathVariable Long id) {
        Voucher voucher = voucherRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy voucher ID: " + id));
        voucher.setActive(!Boolean.TRUE.equals(voucher.getActive()));
        return ResponseEntity.ok(voucherRepository.save(voucher));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Map<String, Object>> deleteVoucher(@PathVariable Long id) {
        if (!voucherRepository.existsById(id)) {
            throw new IllegalArgumentException("Không tìm thấy voucher ID: " + id);
        }
        voucherRepository.deleteById(id);
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã xóa voucher thành công"));
    }

    @GetMapping("/validate")
    public ResponseEntity<Map<String, Object>> validateVoucher(
            @RequestParam String code,
            @RequestParam(required = false, defaultValue = "0") long subtotal,
            @RequestParam(required = false) String email,
            Authentication authentication
    ) {
        String cleanCode = code.trim().toUpperCase();
        Optional<Voucher> opt = voucherRepository.findByCodeIgnoreCase(cleanCode);
        if (opt.isEmpty()) {
            return ResponseEntity.ok(Map.of(
                    "valid", false,
                    "code", cleanCode,
                    "message", "Mã ưu đãi [" + cleanCode + "] không tồn tại trên hệ thống."
            ));
        }

        Voucher voucher = opt.get();
        if (!Boolean.TRUE.equals(voucher.getActive())) {
            return ResponseEntity.ok(Map.of(
                    "valid", false,
                    "code", cleanCode,
                    "message", "Mã ưu đãi [" + cleanCode + "] hiện đang tạm dừng hoặc đã hết hiệu lực."
            ));
        }

        String resolvedEmail = resolveOptionalEmail(email, authentication);
        if (voucher.getOwnerEmail() != null && !voucher.getOwnerEmail().isBlank()) {
            if (resolvedEmail == null || resolvedEmail.isBlank()
                    || !voucher.getOwnerEmail().equalsIgnoreCase(resolvedEmail.trim())) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mã ưu đãi [" + cleanCode + "] chỉ dành riêng cho tài khoản đã đổi điểm."
                ));
            }
        }

        String requiredTier = LoyaltyService.normalizeTier(voucher.getMinTier());
        if (LoyaltyService.tierRank(requiredTier) > 1) {
            if (resolvedEmail == null || resolvedEmail.isBlank()) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mã [" + cleanCode + "] chỉ dành cho hội viên từ " + LoyaltyService.tierLabel(requiredTier) + " trở lên. Vui lòng đăng nhập để xác minh."
                ));
            }
            var membership = loyaltyService.getOrCreateMembership(resolvedEmail);
            String userTier = membership != null ? LoyaltyService.normalizeTier(membership.getTier()) : "BRONZE";
            if (!LoyaltyService.meetsTier(userTier, requiredTier)) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", String.format("Mã [%s] yêu cầu từ %s trở lên (Hạng hiện tại: %s).",
                                cleanCode, LoyaltyService.tierLabel(requiredTier), LoyaltyService.tierLabel(userTier))
                ));
            }
        }

        // Check if user already used this voucher (1 use per account)
        if (resolvedEmail != null && !resolvedEmail.isBlank()) {
            boolean used = orderRepository.hasUserUsedVoucher(resolvedEmail, cleanCode);
            if (used) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mỗi tài khoản chỉ được sử dụng mã [" + cleanCode + "] 1 lần. Bạn đã áp dụng mã này trong đơn hàng trước."
                ));
            }
        }

        // Min order check
        long minOrder = 0L;
        if (voucher.getMinOrder() != null && !voucher.getMinOrder().isBlank()) {
            try {
                minOrder = Long.parseLong(voucher.getMinOrder().replaceAll("[^0-9]", ""));
            } catch (Exception ignored) {
                minOrder = 0L;
            }
        }

        if (subtotal > 0 && subtotal < minOrder) {
            return ResponseEntity.ok(Map.of(
                    "valid", false,
                    "code", cleanCode,
                    "message", String.format("Đơn hàng tối thiểu phải từ %,d đ để áp dụng mã [%s].", minOrder, cleanCode)
            ));
        }

        // Discount computation from DB configuration
        long discountAmount = 0L;
        if (voucher.getDiscount() != null && !voucher.getDiscount().isBlank()) {
            String d = voucher.getDiscount().trim();
            if (d.endsWith("%")) {
                try {
                    double pct = Double.parseDouble(d.replace("%", "").trim()) / 100.0;
                    discountAmount = Math.round(subtotal * pct);
                } catch (Exception ignored) {
                    discountAmount = 0L;
                }
            } else {
                try {
                    discountAmount = Long.parseLong(d.replaceAll("[^0-9]", ""));
                } catch (Exception ignored) {
                    discountAmount = 0L;
                }
            }
        }

        String badgeText = voucher.getBadge() != null ? voucher.getBadge().toUpperCase() : "";
        String type = (cleanCode.contains("SHIP") || badgeText.contains("FREESHIP")) ? "freeship" : "discount";

        return ResponseEntity.ok(Map.of(
                "valid", true,
                "code", cleanCode,
                "type", type,
                "discount", discountAmount,
                "message", "Áp dụng mã giảm giá thành công!"
        ));
    }
}
