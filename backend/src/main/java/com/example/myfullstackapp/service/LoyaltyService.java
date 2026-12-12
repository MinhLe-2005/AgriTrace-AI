package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.loyalty.LoyaltyRewardRequest;
import com.example.myfullstackapp.entity.LoyaltyMembership;
import com.example.myfullstackapp.entity.LoyaltyReward;
import com.example.myfullstackapp.entity.LoyaltyTransaction;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.entity.UserVoucher;
import com.example.myfullstackapp.entity.Voucher;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.LoyaltyMembershipRepository;
import com.example.myfullstackapp.repository.LoyaltyRewardRepository;
import com.example.myfullstackapp.repository.LoyaltyTransactionRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.repository.UserVoucherRepository;
import com.example.myfullstackapp.repository.VoucherRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class LoyaltyService {

    private final LoyaltyMembershipRepository loyaltyMembershipRepository;
    private final LoyaltyTransactionRepository loyaltyTransactionRepository;
    private final UserRepository userRepository;
    private final VoucherRepository voucherRepository;
    private final UserVoucherRepository userVoucherRepository;
    private final LoyaltyRewardRepository loyaltyRewardRepository;

    private static final BigDecimal TIER_SILVER_THRESHOLD = BigDecimal.valueOf(1_000_000);
    private static final BigDecimal TIER_GOLD_THRESHOLD = BigDecimal.valueOf(3_000_000);
    private static final BigDecimal TIER_DIAMOND_THRESHOLD = BigDecimal.valueOf(7_000_000);

    @Transactional
    public LoyaltyMembership getOrCreateMembership(String email) {
        String safeEmail = (email != null && !email.isBlank()) ? email.trim() : "customer@gmail.com";
        Optional<LoyaltyMembership> existing = loyaltyMembershipRepository.findByUserEmailIgnoreCase(safeEmail);
        if (existing.isPresent()) {
            return existing.get();
        }

        // Try to find User by email, or fallback to default customer
        User user = userRepository.findByEmailIgnoreCase(safeEmail)
                .orElseGet(() -> userRepository.findByEmailIgnoreCase("customer@gmail.com")
                        .orElse(null));

        if (user == null) {
            log.warn("Cannot find user for email: {}, loyalty creation skipped", safeEmail);
            return null;
        }

        // Check again by user ID in case email matching differed
        Optional<LoyaltyMembership> byUserId = loyaltyMembershipRepository.findByUserId(user.getId());
        if (byUserId.isPresent()) {
            return byUserId.get();
        }

        LoyaltyMembership membership = LoyaltyMembership.builder()
                .user(user)
                .currentPoints(100)
                .lifetimePoints(100)
                .tier("BRONZE")
                .totalSpent(BigDecimal.ZERO)
                .build();

        LoyaltyMembership saved = loyaltyMembershipRepository.save(membership);

        LoyaltyTransaction welcomeTx = LoyaltyTransaction.builder()
                .user(user)
                .points(100)
                .transactionType("BONUS")
                .description("Thưởng 100 điểm chào mừng thành viên mới AgriClub")
                .build();
        loyaltyTransactionRepository.save(welcomeTx);

        log.info("Initialized new Loyalty membership for user: {} with 100 welcome points", safeEmail);
        return saved;
    }

    public List<LoyaltyTransaction> getRecentTransactions(String email) {
        String safeEmail = (email != null && !email.isBlank()) ? email.trim() : "customer@gmail.com";
        return loyaltyTransactionRepository.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(safeEmail);
    }

    @Transactional
    public void awardOrderPoints(String email, long amount, String orderCode, int basePoints) {
        try {
            if (email == null || email.isBlank() || orderCode == null || orderCode.isBlank()) return;
            LoyaltyMembership membership = getOrCreateMembership(email);
            if (membership == null) return;

            String marker = "#" + orderCode + " ";
            List<LoyaltyTransaction> existingTxs = loyaltyTransactionRepository.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(email);
            boolean alreadyEarned = existingTxs.stream().anyMatch(t ->
                    "EARNED".equalsIgnoreCase(t.getTransactionType())
                            && t.getDescription() != null
                            && t.getDescription().contains(marker));
            if (alreadyEarned) {
                log.debug("Points already awarded for order #{}, skipping duplicate award", orderCode);
                return;
            }

            double multiplier = switch (membership.getTier().toUpperCase()) {
                case "SILVER" -> 1.2;
                case "GOLD" -> 1.5;
                case "DIAMOND" -> 2.0;
                default -> 1.0;
            };

            int finalPoints = (int) Math.round(basePoints * multiplier);
            if (finalPoints <= 0) finalPoints = 1;

            membership.setCurrentPoints(membership.getCurrentPoints() + finalPoints);
            membership.setLifetimePoints(membership.getLifetimePoints() + finalPoints);
            membership.setTotalSpent(membership.getTotalSpent().add(BigDecimal.valueOf(amount)));

            // Re-evaluate Tier
            String oldTier = membership.getTier();
            String newTier = evaluateTier(membership.getTotalSpent());
            if (!newTier.equalsIgnoreCase(oldTier)) {
                membership.setTier(newTier);
                int bonusPoints = switch (newTier) {
                    case "SILVER" -> 50;
                    case "GOLD" -> 100;
                    case "DIAMOND" -> 200;
                    default -> 0;
                };
                if (bonusPoints > 0) {
                    membership.setCurrentPoints(membership.getCurrentPoints() + bonusPoints);
                    membership.setLifetimePoints(membership.getLifetimePoints() + bonusPoints);
                    loyaltyTransactionRepository.save(LoyaltyTransaction.builder()
                            .user(membership.getUser())
                            .points(bonusPoints)
                            .transactionType("BONUS")
                            .description(String.format("Thưởng %d điểm thăng hạng lên %s!", bonusPoints, newTier))
                            .build());
                }
            }

            loyaltyMembershipRepository.save(membership);

            loyaltyTransactionRepository.save(LoyaltyTransaction.builder()
                    .user(membership.getUser())
                    .points(finalPoints)
                    .transactionType("EARNED")
                    .description("Tích điểm từ đơn hàng #" + orderCode + " (Hạng " + oldTier + " x" + multiplier + ")")
                    .build());

            log.info("Awarded {} points to {} for order #{}", finalPoints, email, orderCode);
        } catch (Exception e) {
            log.error("Failed to award points for order #{}: {}", orderCode, e.getMessage(), e);
        }
    }

    @Transactional
    public boolean awardReviewPoints(String email, String orderCode, int points) {
        try {
            if (email == null || email.isBlank() || orderCode == null || orderCode.isBlank()) {
                return false;
            }
            String cleanCode = orderCode.replace("#", "").trim().toUpperCase(Locale.ROOT);
            LoyaltyMembership membership = getOrCreateMembership(email);
            if (membership == null) return false;

            List<LoyaltyTransaction> existingTxs = loyaltyTransactionRepository.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(membership.getUser().getEmail());
            boolean alreadyAwarded = existingTxs.stream().anyMatch(t -> {
                String desc = t.getDescription() != null ? t.getDescription().toUpperCase(Locale.ROOT) : "";
                return "BONUS".equalsIgnoreCase(t.getTransactionType())
                        && descriptionHasOrderCode(t.getDescription(), cleanCode)
                        && (desc.contains("ĐÁNH GIÁ") || desc.contains("ĐỒNG KIỂM"));
            });
            if (alreadyAwarded) {
                log.info("Review points already awarded for order #{}, skipping duplicate", cleanCode);
                return false;
            }

            int cur = membership.getCurrentPoints() != null ? membership.getCurrentPoints() : 0;
            int life = membership.getLifetimePoints() != null ? membership.getLifetimePoints() : 0;
            membership.setCurrentPoints(cur + points);
            membership.setLifetimePoints(life + points);
            loyaltyMembershipRepository.save(membership);

            LoyaltyTransaction tx = LoyaltyTransaction.builder()
                    .user(membership.getUser())
                    .points(points)
                    .transactionType("BONUS")
                    .description("Thưởng " + points + " điểm: Đồng kiểm độ tươi & Đánh giá đơn #" + cleanCode)
                    .build();
            loyaltyTransactionRepository.save(tx);
            log.info("Awarded {} review points to user {} for order #{}", points, email, cleanCode);
            return true;
        } catch (Exception e) {
            log.error("Failed to award review points: {}", e.getMessage(), e);
            return false;
        }
    }

    public static String normalizeTier(String tier) {
        if (tier == null || tier.isBlank()) return "BRONZE";
        return switch (tier.trim().toUpperCase(Locale.ROOT)) {
            case "SILVER", "BẠC", "BAC" -> "SILVER";
            case "GOLD", "VÀNG", "VANG" -> "GOLD";
            case "DIAMOND", "KIM CƯƠNG", "KIM CUONG" -> "DIAMOND";
            default -> "BRONZE";
        };
    }

    public static int tierRank(String tier) {
        return switch (normalizeTier(tier)) {
            case "SILVER" -> 2;
            case "GOLD" -> 3;
            case "DIAMOND" -> 4;
            default -> 1;
        };
    }

    public static boolean meetsTier(String userTier, String requiredMinTier) {
        return tierRank(userTier) >= tierRank(requiredMinTier);
    }

    public static String tierLabel(String tier) {
        return switch (normalizeTier(tier)) {
            case "SILVER" -> "SILVER (Bạc)";
            case "GOLD" -> "GOLD (Vàng)";
            case "DIAMOND" -> "DIAMOND (Kim Cương)";
            default -> "BRONZE (Đồng)";
        };
    }

    /** Tính điểm cơ bản theo giá trị tiền hàng (số lượng × đơn giá, không tính phí giao hàng): 10.000 đ = 1 điểm. */
    public static int computeBasePointsFromOrder(Long total, Long shippingFee) {
        long safeTotal = total != null ? total : 0L;
        long safeShip = shippingFee != null ? shippingFee : 0L;
        long eligibleProductAmount = Math.max(0L, safeTotal - safeShip);
        if (eligibleProductAmount <= 0L) return 0;
        return Math.max(1, (int) (eligibleProductAmount / 10000L));
    }

    /** Lấy điểm cơ bản của đơn: ưu tiên pointsAwarded đã chốt, sau đó theo subtotal (tiền hàng), cuối cùng fallback total - ship. */
    public static int resolveOrderBasePoints(com.example.myfullstackapp.entity.Order order) {
        if (order == null) return 0;
        if (order.getPointsAwarded() != null && order.getPointsAwarded() > 0) {
            return order.getPointsAwarded();
        }
        if (order.getSubtotal() != null && order.getSubtotal() > 0L) {
            return computeBasePointsFromOrder(order.getSubtotal(), 0L);
        }
        return computeBasePointsFromOrder(order.getTotal(), order.getShippingFee());
    }

    public static void validateDiscountFormat(String discount) {
        if (discount == null || discount.isBlank()) {
            throw new IllegalArgumentException("Mức giảm không được để trống");
        }
        String d = discount.trim();
        if (d.endsWith("%")) {
            try {
                double pct = Double.parseDouble(d.replace("%", "").trim());
                if (pct > 0 && pct <= 100) return;
            } catch (NumberFormatException ignored) {
                // fall through
            }
            throw new IllegalArgumentException("Mức giảm phần trăm phải trong khoảng 1-100%");
        }
        String digits = d.replaceAll("[^0-9]", "");
        if (digits.isEmpty() || Long.parseLong(digits) <= 0) {
            throw new IllegalArgumentException("Mức giảm phải là phần trăm (VD: 10%) hoặc số tiền dương (VD: 20000)");
        }
    }

    public List<LoyaltyReward> getPublicRewards() {
        return loyaltyRewardRepository.findByActiveTrueOrderByPointsCostAsc();
    }

    public List<LoyaltyReward> getAdminRewards() {
        return loyaltyRewardRepository.findAllByOrderByPointsCostAsc();
    }

    @Transactional
    public LoyaltyReward createReward(LoyaltyRewardRequest req) {
        String prefix = normalizeCodePrefix(req.getCodePrefix());
        if (loyaltyRewardRepository.existsByCodePrefixIgnoreCase(prefix)) {
            throw new ConflictException("Tiền tố mã gói đổi điểm [" + prefix + "] đã tồn tại");
        }
        validateDiscountFormat(req.getDiscount());
        String rewardType = "FREESHIP".equalsIgnoreCase(req.getRewardType()) ? "FREESHIP" : "DISCOUNT";

        LoyaltyReward reward = LoyaltyReward.builder()
                .codePrefix(prefix)
                .title(req.getTitle().trim())
                .description(req.getDescription() != null ? req.getDescription().trim() : "")
                .tag(req.getTag() != null && !req.getTag().isBlank() ? req.getTag().trim() : "Đổi điểm")
                .pointsCost(req.getPointsCost())
                .discount(req.getDiscount().trim())
                .minOrder(normalizeMinOrder(req.getMinOrder()))
                .minTier(normalizeTier(req.getMinTier()))
                .validDays(req.getValidDays() != null ? req.getValidDays() : 30)
                .rewardType(rewardType)
                .active(req.getActive() == null || req.getActive())
                .createdAt(LocalDateTime.now())
                .updatedAt(LocalDateTime.now())
                .build();
        return loyaltyRewardRepository.save(reward);
    }

    @Transactional
    public LoyaltyReward updateReward(Long id, LoyaltyRewardRequest req) {
        LoyaltyReward existing = loyaltyRewardRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy gói đổi điểm ID: " + id));
        String prefix = normalizeCodePrefix(req.getCodePrefix());
        loyaltyRewardRepository.findByCodePrefixIgnoreCase(prefix)
                .filter(other -> !other.getId().equals(id))
                .ifPresent(other -> {
                    throw new ConflictException("Tiền tố mã gói đổi điểm [" + prefix + "] đã tồn tại");
                });
        validateDiscountFormat(req.getDiscount());

        existing.setCodePrefix(prefix);
        existing.setTitle(req.getTitle().trim());
        existing.setDescription(req.getDescription() != null ? req.getDescription().trim() : "");
        existing.setTag(req.getTag() != null && !req.getTag().isBlank() ? req.getTag().trim() : "Đổi điểm");
        existing.setPointsCost(req.getPointsCost());
        existing.setDiscount(req.getDiscount().trim());
        existing.setMinOrder(normalizeMinOrder(req.getMinOrder()));
        existing.setMinTier(normalizeTier(req.getMinTier()));
        existing.setValidDays(req.getValidDays() != null ? req.getValidDays() : 30);
        existing.setRewardType("FREESHIP".equalsIgnoreCase(req.getRewardType()) ? "FREESHIP" : "DISCOUNT");
        if (req.getActive() != null) {
            existing.setActive(req.getActive());
        }
        existing.setUpdatedAt(LocalDateTime.now());
        return loyaltyRewardRepository.save(existing);
    }

    @Transactional
    public LoyaltyReward toggleReward(Long id) {
        LoyaltyReward reward = loyaltyRewardRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy gói đổi điểm ID: " + id));
        reward.setActive(!Boolean.TRUE.equals(reward.getActive()));
        reward.setUpdatedAt(LocalDateTime.now());
        return loyaltyRewardRepository.save(reward);
    }

    @Transactional
    public void deleteReward(Long id) {
        if (!loyaltyRewardRepository.existsById(id)) {
            throw new IllegalArgumentException("Không tìm thấy gói đổi điểm ID: " + id);
        }
        loyaltyRewardRepository.deleteById(id);
    }

    private static String normalizeCodePrefix(String rawPrefix) {
        String p = rawPrefix.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9_-]", "");
        if (p.isEmpty()) {
            throw new IllegalArgumentException("Tiền tố mã không hợp lệ");
        }
        return (p.endsWith("-") || p.endsWith("_")) ? p : p + "-";
    }

    private static String normalizeMinOrder(String rawMinOrder) {
        if (rawMinOrder == null || rawMinOrder.isBlank()) return "0";
        String digits = rawMinOrder.replaceAll("[^0-9]", "");
        return digits.isEmpty() ? "0" : digits;
    }

    private static String computeRewardBadge(String rewardType, String discount) {
        if ("FREESHIP".equalsIgnoreCase(rewardType)) return "FREESHIP";
        String d = discount.trim();
        if (d.endsWith("%")) return "-" + d;
        String digits = d.replaceAll("[^0-9]", "");
        if (!digits.isEmpty()) {
            long val = Long.parseLong(digits);
            if (val >= 1000 && val % 1000 == 0) {
                return "-" + (val / 1000) + "K";
            }
            return "-" + val + "đ";
        }
        return "-ƯU ĐÃI";
    }

    @Transactional
    public Voucher redeemReward(String email, Long rewardId, String legacyVoucherType) {
        LoyaltyMembership membership = getOrCreateMembership(email);
        if (membership == null) {
            throw new IllegalArgumentException("Không tìm thấy thông tin hội viên của bạn.");
        }

        LoyaltyReward reward;
        if (rewardId != null) {
            reward = loyaltyRewardRepository.findById(rewardId)
                    .orElseThrow(() -> new IllegalArgumentException("Gói đổi điểm không tồn tại hoặc đã bị Admin gỡ bỏ."));
        } else {
            String legacyPrefix = switch (legacyVoucherType != null ? legacyVoucherType.trim().toUpperCase(Locale.ROOT) : "") {
                case "FREESHIP" -> "FREESHIP-";
                case "DISCOUNT30" -> "AGRI30K-";
                case "DISCOUNT50" -> "VIPGOLD-";
                case "DISCOUNT10" -> "AGRI10K-";
                default -> throw new IllegalArgumentException("Vui lòng chọn gói đổi điểm hợp lệ từ danh sách hiện có.");
            };
            reward = loyaltyRewardRepository.findByCodePrefixIgnoreCase(legacyPrefix)
                    .orElseThrow(() -> new IllegalArgumentException("Gói đổi điểm [" + legacyPrefix + "] hiện không còn mở."));
        }

        if (!Boolean.TRUE.equals(reward.getActive())) {
            throw new IllegalArgumentException("Gói đổi điểm [" + reward.getTitle() + "] hiện đang tạm dừng.");
        }

        String userTier = normalizeTier(membership.getTier());
        String requiredTier = normalizeTier(reward.getMinTier());
        if (!meetsTier(userTier, requiredTier)) {
            throw new IllegalArgumentException(String.format(
                    "Gói \"%s\" chỉ dành cho hội viên từ %s trở lên (Hạng hiện tại của bạn: %s).",
                    reward.getTitle(), tierLabel(requiredTier), tierLabel(userTier)
            ));
        }

        int pointsCost = reward.getPointsCost();
        int currentPts = membership.getCurrentPoints() != null ? membership.getCurrentPoints() : 0;
        if (currentPts < pointsCost) {
            throw new IllegalArgumentException(String.format(
                    "Bạn không đủ điểm! Cần %d điểm (Số dư hiện tại: %d điểm).",
                    pointsCost, currentPts
            ));
        }

        String ownerEmail = membership.getUser().getEmail().trim().toLowerCase(Locale.ROOT);
        membership.setCurrentPoints(currentPts - pointsCost);
        loyaltyMembershipRepository.save(membership);

        String code = reward.getCodePrefix() + UUID.randomUUID().toString().substring(0, 4).toUpperCase(Locale.ROOT);
        while (voucherRepository.existsByCodeIgnoreCase(code)) {
            code = reward.getCodePrefix() + UUID.randomUUID().toString().substring(0, 4).toUpperCase(Locale.ROOT);
        }

        int validDays = reward.getValidDays() != null && reward.getValidDays() > 0 ? reward.getValidDays() : 30;
        String expStr = LocalDate.now().plusDays(validDays).format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        String badge = computeRewardBadge(reward.getRewardType(), reward.getDiscount());

        Voucher voucher = Voucher.builder()
                .code(code)
                .title(reward.getTitle())
                .description("Mã ưu đãi đổi từ " + pointsCost + " điểm AgriClub dành cho " + membership.getUser().getFullName())
                .badge(badge)
                .badgeColor("bg-emerald-100 text-emerald-800")
                .discount(reward.getDiscount())
                .minOrder(reward.getMinOrder() != null ? reward.getMinOrder() : "0")
                .minTier(requiredTier)
                .exp(expStr)
                .ownerEmail(ownerEmail)
                .active(true)
                .build();

        Voucher savedVoucher = voucherRepository.save(voucher);

        loyaltyTransactionRepository.save(LoyaltyTransaction.builder()
                .user(membership.getUser())
                .points(-pointsCost)
                .transactionType("REDEEMED")
                .description("Đổi " + pointsCost + " điểm nhận mã [" + code + "]: " + reward.getTitle())
                .build());

        userVoucherRepository.save(UserVoucher.builder()
                .userEmail(ownerEmail)
                .voucherCode(code)
                .savedAt(LocalDateTime.now())
                .build());

        log.info("User {} redeemed reward [{}] -> voucher [{}] for {} points (tier: {}, remaining: {})",
                ownerEmail, reward.getTitle(), code, pointsCost, userTier, membership.getCurrentPoints());
        return savedVoucher;
    }

    @Transactional
    public Voucher saveVoucherToWallet(String email, String voucherCode) {
        if (email == null || email.isBlank() || voucherCode == null || voucherCode.isBlank()) {
            throw new IllegalArgumentException("Thông tin tài khoản hoặc mã voucher không hợp lệ");
        }
        String cleanEmail = email.trim().toLowerCase(Locale.ROOT);
        String cleanCode = voucherCode.trim().toUpperCase(Locale.ROOT);

        Voucher voucher = voucherRepository.findByCodeIgnoreCaseAndActiveTrue(cleanCode)
                .orElseThrow(() -> new IllegalArgumentException("Mã voucher [" + cleanCode + "] không tồn tại, đang tạm dừng hoặc đã hết hạn"));

        if (voucher.getOwnerEmail() != null && !voucher.getOwnerEmail().isBlank()
                && !voucher.getOwnerEmail().equalsIgnoreCase(cleanEmail)) {
            throw new IllegalArgumentException("Mã voucher [" + cleanCode + "] thuộc tài khoản hội viên khác");
        }

        String requiredTier = normalizeTier(voucher.getMinTier());
        if (tierRank(requiredTier) > 1) {
            LoyaltyMembership membership = getOrCreateMembership(cleanEmail);
            String userTier = membership != null ? normalizeTier(membership.getTier()) : "BRONZE";
            if (!meetsTier(userTier, requiredTier)) {
                throw new IllegalArgumentException(String.format(
                        "Mã voucher [%s] chỉ dành cho hội viên từ %s trở lên (Hạng hiện tại: %s).",
                        cleanCode, tierLabel(requiredTier), tierLabel(userTier)
                ));
            }
        }

        if (!userVoucherRepository.existsByUserEmailIgnoreCaseAndVoucherCodeIgnoreCase(cleanEmail, cleanCode)) {
            userVoucherRepository.save(UserVoucher.builder()
                    .userEmail(cleanEmail)
                    .voucherCode(cleanCode)
                    .savedAt(LocalDateTime.now())
                    .build());
        }
        return voucher;
    }

    @Transactional(readOnly = true)
    public List<Voucher> getWalletVouchers(String email) {
        if (email == null || email.isBlank()) {
            return List.of();
        }
        String cleanEmail = email.trim().toLowerCase(Locale.ROOT);
        Map<String, Voucher> walletMap = new LinkedHashMap<>();

        // 1. Vouchers cá nhân đã đổi bằng điểm của tài khoản này
        for (Voucher owned : voucherRepository.findByActiveTrueAndOwnerEmailIgnoreCase(cleanEmail)) {
            walletMap.put(owned.getCode().toUpperCase(Locale.ROOT), owned);
        }

        // 2. Vouchers công khai người dùng đã bấm Lưu
        for (UserVoucher uv : userVoucherRepository.findByUserEmailIgnoreCaseOrderBySavedAtDesc(cleanEmail)) {
            String code = uv.getVoucherCode().toUpperCase(Locale.ROOT);
            if (!walletMap.containsKey(code)) {
                voucherRepository.findByCodeIgnoreCaseAndActiveTrue(code).ifPresent(v -> {
                    if (v.getOwnerEmail() == null || v.getOwnerEmail().isBlank()
                            || v.getOwnerEmail().equalsIgnoreCase(cleanEmail)) {
                        walletMap.put(code, v);
                    }
                });
            }
        }
        return new ArrayList<>(walletMap.values());
    }

    @Transactional
    public void adminAddBonusPoints(UUID userId, int points, String reason) {
        if (points == 0) {
            throw new IllegalArgumentException("Số điểm điều chỉnh phải khác 0");
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy người dùng với ID: " + userId));

        LoyaltyMembership membership = loyaltyMembershipRepository.findByUserId(userId)
                .orElseGet(() -> getOrCreateMembership(user.getEmail()));

        if (membership.getCurrentPoints() + points < 0) {
            throw new IllegalArgumentException("Không thể trừ " + (-points) + " điểm: hội viên chỉ còn "
                    + membership.getCurrentPoints() + " điểm");
        }
        membership.setCurrentPoints(membership.getCurrentPoints() + points);
        if (points > 0) {
            membership.setLifetimePoints(membership.getLifetimePoints() + points);
        }
        loyaltyMembershipRepository.save(membership);

        loyaltyTransactionRepository.save(LoyaltyTransaction.builder()
                .user(user)
                .points(points)
                .transactionType(points >= 0 ? "BONUS" : "REDEEMED")
                .description(reason != null && !reason.isBlank() ? reason : "Điều chỉnh điểm từ Quản trị viên (Admin)")
                .build());

        log.info("Admin updated points for user {}: {} pts, reason: {}", user.getEmail(), points, reason);
    }

    /**
     * Thu hồi điểm đã tích của một đơn khi đơn bị hủy/hoàn tiền: trừ đúng số điểm EARNED của đơn
     * và trừ lại tổng chi tiêu. Hạng thành viên giữ nguyên để tránh hạ hạng đột ngột.
     * Gọi nhiều lần cho cùng một đơn chỉ thu hồi một lần.
     */
    @Transactional
    public void revokeOrderPoints(String email, String orderCode, long orderTotal) {
        try {
            if (email == null || email.isBlank() || orderCode == null) return;
            LoyaltyMembership membership = getOrCreateMembership(email);
            if (membership == null) return;

            String marker = "#" + orderCode + " ";
            List<LoyaltyTransaction> txs = loyaltyTransactionRepository.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(email);
            boolean alreadyRevoked = txs.stream().anyMatch(t ->
                    ("REVOKED".equalsIgnoreCase(t.getTransactionType()) || "REDEEMED".equalsIgnoreCase(t.getTransactionType()))
                            && t.getDescription() != null
                            && t.getDescription().contains("Thu hồi điểm")
                            && t.getDescription().contains(marker));
            if (alreadyRevoked) return;
            int earned = txs.stream()
                    .filter(t -> "EARNED".equalsIgnoreCase(t.getTransactionType())
                            && t.getDescription() != null && t.getDescription().contains(marker))
                    .mapToInt(t -> t.getPoints() != null ? t.getPoints() : 0)
                    .sum();
            if (earned <= 0) return;

            int currentPts = membership.getCurrentPoints() != null ? membership.getCurrentPoints() : 0;
            membership.setCurrentPoints(currentPts - earned);
            BigDecimal spent = membership.getTotalSpent() != null ? membership.getTotalSpent() : BigDecimal.ZERO;
            membership.setTotalSpent(spent.subtract(BigDecimal.valueOf(orderTotal)).max(BigDecimal.ZERO));
            loyaltyMembershipRepository.save(membership);

            loyaltyTransactionRepository.save(LoyaltyTransaction.builder()
                    .user(membership.getUser())
                    .points(-earned)
                    .transactionType("REVOKED")
                    .description("Thu hồi điểm do hủy/hoàn tiền đơn hàng #" + orderCode + " (-" + earned + " điểm)")
                    .build());
            log.info("Revoked {} points from {} for cancelled order #{}", earned, email, orderCode);
        } catch (Exception e) {
            log.error("Failed to revoke points for cancelled order #{}: {}", orderCode, e.getMessage());
        }
    }

    public List<LoyaltyMembership> getAllMembersForAdmin() {
        return loyaltyMembershipRepository.findAllByOrderByCurrentPointsDesc();
    }

    private String evaluateTier(BigDecimal totalSpent) {
        if (totalSpent == null) return "BRONZE";
        if (totalSpent.compareTo(TIER_DIAMOND_THRESHOLD) >= 0) return "DIAMOND";
        if (totalSpent.compareTo(TIER_GOLD_THRESHOLD) >= 0) return "GOLD";
        if (totalSpent.compareTo(TIER_SILVER_THRESHOLD) >= 0) return "SILVER";
        return "BRONZE";
    }

    /** Match exact order code marker (e.g. #AGRI-1) without colliding with prefix-sharing codes like #AGRI-10. */
    private static boolean descriptionHasOrderCode(String description, String cleanCode) {
        if (description == null || cleanCode == null || cleanCode.isBlank()) return false;
        return java.util.regex.Pattern
                .compile("#" + java.util.regex.Pattern.quote(cleanCode) + "(?![A-Z0-9-])",
                        java.util.regex.Pattern.CASE_INSENSITIVE)
                .matcher(description)
                .find();
    }
}
