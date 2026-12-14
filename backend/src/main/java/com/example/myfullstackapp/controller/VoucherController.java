package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.voucher.CreateVoucherRequest;
import com.example.myfullstackapp.entity.Voucher;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.VoucherRepository;
import com.example.myfullstackapp.service.LoyaltyService;
import com.example.myfullstackapp.service.VoucherRuleHelper;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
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
        Set<String> usedCodes = (resolvedEmail != null && !resolvedEmail.isBlank())
                ? new HashSet<>(extractUsedVoucherCodes(resolvedEmail))
                : Set.of();
        LocalDate today = LocalDate.now();
        Map<String, Voucher> result = new LinkedHashMap<>();
        for (Voucher v : voucherRepository.findByActiveTrueAndOwnerEmailIsNull()) {
            String upperCode = v.getCode() != null ? v.getCode().toUpperCase(Locale.ROOT) : "";
            if (!usedCodes.contains(upperCode) && !VoucherRuleHelper.isExpired(v.getExp(), today)) {
                result.put(upperCode, v);
            }
        }
        if (resolvedEmail != null && !resolvedEmail.isBlank()) {
            for (Voucher v : voucherRepository.findByActiveTrueAndOwnerEmailIgnoreCase(resolvedEmail)) {
                String upperCode = v.getCode() != null ? v.getCode().toUpperCase(Locale.ROOT) : "";
                if (!usedCodes.contains(upperCode) && !VoucherRuleHelper.isExpired(v.getExp(), today)) {
                    result.put(upperCode, v);
                }
            }
        }
        return ResponseEntity.ok(new ArrayList<>(result.values()));
    }

    @GetMapping("/eligibility")
    public ResponseEntity<Map<String, Object>> getVoucherEligibility(
            @RequestParam(required = false) String email,
            Authentication authentication
    ) {
        String resolvedEmail = resolveOptionalEmail(email, authentication);
        String userTier = "BRONZE";
        long nonCancelledOrderCount = 0L;
        List<String> usedCodes = List.of();
        if (resolvedEmail != null && !resolvedEmail.isBlank()) {
            var membership = loyaltyService.getOrCreateMembership(resolvedEmail);
            if (membership != null) {
                userTier = LoyaltyService.normalizeTier(membership.getTier());
            }
            nonCancelledOrderCount = orderRepository.countByUserEmailIgnoreCaseAndStatusNot(resolvedEmail.trim(), "CANCELLED");
            usedCodes = extractUsedVoucherCodes(resolvedEmail.trim());
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("userTier", userTier);
        body.put("nonCancelledOrderCount", nonCancelledOrderCount);
        body.put("firstOrderEligible", nonCancelledOrderCount == 0L);
        body.put("usedCodes", usedCodes);
        return ResponseEntity.ok(body);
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
        Set<String> usedCodes = new HashSet<>(extractUsedVoucherCodes(resolvedEmail));
        List<Voucher> wallet = loyaltyService.getWalletVouchers(resolvedEmail);
        if (usedCodes.isEmpty() || wallet == null) {
            return ResponseEntity.ok(wallet != null ? wallet : List.of());
        }
        return ResponseEntity.ok(wallet.stream()
                .filter(v -> v.getCode() == null || !usedCodes.contains(v.getCode().toUpperCase(Locale.ROOT)))
                .toList());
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

    private List<String> extractUsedVoucherCodes(String email) {
        if (email == null || email.isBlank()) {
            return List.of();
        }
        return VoucherRuleHelper.extractDistinctUsedCodes(orderRepository.findUsedVoucherStringsByUser(email.trim()));
    }

    @GetMapping("/used")
    public ResponseEntity<List<String>> getUsedVouchers(
            @RequestParam(required = false) String email,
            Authentication authentication
    ) {
        String resolvedEmail = resolveOptionalEmail(email, authentication);
        return ResponseEntity.ok(extractUsedVoucherCodes(resolvedEmail));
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
                .maxDiscount(req.getMaxDiscount() != null && req.getMaxDiscount() > 0 ? req.getMaxDiscount() : null)
                .firstOrderOnly(Boolean.TRUE.equals(req.getFirstOrderOnly()))
                .applicableCert(req.getApplicableCert() != null && !req.getApplicableCert().isBlank()
                        ? req.getApplicableCert().trim().toUpperCase() : null)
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
        existing.setMaxDiscount(req.getMaxDiscount() != null && req.getMaxDiscount() > 0 ? req.getMaxDiscount() : null);
        existing.setFirstOrderOnly(Boolean.TRUE.equals(req.getFirstOrderOnly()));
        existing.setApplicableCert(req.getApplicableCert() != null && !req.getApplicableCert().isBlank()
                ? req.getApplicableCert().trim().toUpperCase() : null);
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
            @RequestParam(required = false) String certs,
            @RequestParam(required = false) Long eligibleSubtotal,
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
                    "message", "Mã ưu đãi [" + cleanCode + "] hiện đang tạm dừng."
            ));
        }

        if (VoucherRuleHelper.isExpired(voucher.getExp(), LocalDate.now())) {
            return ResponseEntity.ok(Map.of(
                    "valid", false,
                    "code", cleanCode,
                    "message", "Mã ưu đãi [" + cleanCode + "] đã hết hạn sử dụng (" + voucher.getExp() + ")."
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

        if (Boolean.TRUE.equals(voucher.getFirstOrderOnly())) {
            if (resolvedEmail == null || resolvedEmail.isBlank()) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mã [" + cleanCode + "] chỉ áp dụng cho đơn hàng đầu tiên. Vui lòng đăng nhập."
                ));
            }
            long orderCount = orderRepository.countByUserEmailIgnoreCaseAndStatusNot(resolvedEmail.trim(), "CANCELLED");
            if (orderCount > 0) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mã [" + cleanCode + "] chỉ áp dụng cho đơn hàng đầu tiên trên AgriTrace."
                ));
            }
        }

        // Check if user already used this voucher (1 use per account; cancelled orders unlock reuse)
        if (resolvedEmail != null && !resolvedEmail.isBlank()) {
            List<String> usedCodes = extractUsedVoucherCodes(resolvedEmail);
            if (usedCodes.contains(cleanCode)) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mỗi tài khoản chỉ được sử dụng mã [" + cleanCode + "] 1 lần. Bạn đã áp dụng mã này trong đơn hàng trước."
                ));
            }
        }

        // Check product certification eligibility if applicableCert is configured
        if (voucher.getApplicableCert() != null && !voucher.getApplicableCert().isBlank()
                && certs != null && !certs.isBlank()) {
            List<String> certList = Arrays.stream(certs.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .toList();
            if (!VoucherRuleHelper.matchesCert(voucher.getApplicableCert(), certList)) {
                return ResponseEntity.ok(Map.of(
                        "valid", false,
                        "code", cleanCode,
                        "message", "Mã [" + cleanCode + "] chỉ áp dụng cho nông sản đạt chứng nhận " + voucher.getApplicableCert() + "."
                ));
            }
        }

        // Min order check
        long minOrder = VoucherRuleHelper.parseAmountVnd(voucher.getMinOrder());
        long scopedSubtotal = (eligibleSubtotal != null && eligibleSubtotal > 0) ? eligibleSubtotal : subtotal;
        if (scopedSubtotal < minOrder) {
            long shortfall = Math.max(0L, minOrder - scopedSubtotal);
            return ResponseEntity.ok(Map.of(
                    "valid", false,
                    "code", cleanCode,
                    "message", String.format("Đơn hàng tối thiểu từ %,d đ (cần mua thêm %,d đ) để áp dụng mã [%s].", minOrder, shortfall, cleanCode)
            ));
        }

        long discountAmount = VoucherRuleHelper.computeDiscountAmount(voucher, subtotal, scopedSubtotal);
        String type = VoucherRuleHelper.resolveVoucherType(voucher);

        Map<String, Object> okBody = new LinkedHashMap<>();
        okBody.put("valid", true);
        okBody.put("code", cleanCode);
        okBody.put("type", type);
        okBody.put("discount", discountAmount);
        if (voucher.getMaxDiscount() != null && voucher.getMaxDiscount() > 0) {
            okBody.put("maxDiscount", voucher.getMaxDiscount());
        }
        okBody.put("minOrder", minOrder);
        okBody.put("message", "Áp dụng mã ưu đãi thành công!");
        return ResponseEntity.ok(okBody);
    }
}
