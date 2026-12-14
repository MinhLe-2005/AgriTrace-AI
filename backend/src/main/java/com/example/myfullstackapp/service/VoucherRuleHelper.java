package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.Voucher;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Chuẩn hóa phân tích và kiểm tra điều kiện voucher theo nghiệp vụ sàn TMĐT (Shopee-style).
 */
public final class VoucherRuleHelper {

    private static final Pattern NUMBER_WITH_OPT_K = Pattern.compile("([0-9][0-9.,]*)\\s*([kKmM])?");
    private static final Pattern PERCENT_PATTERN = Pattern.compile("([0-9]+(?:\\.[0-9]+)?)\\s*%");
    private static final Pattern DATE_PATTERN = Pattern.compile("(\\d{1,2}/\\d{1,2}/\\d{4})");
    private static final DateTimeFormatter DMY_FMT = DateTimeFormatter.ofPattern("d/M/yyyy");

    private VoucherRuleHelper() {
    }

    /**
     * Phân tích số tiền VNĐ từ chuỗi cấu hình (VD: "150000", "Đơn từ 100k", "GIẢM 50K", "25.000 đ").
     */
    public static long parseAmountVnd(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0L;
        }
        Matcher m = NUMBER_WITH_OPT_K.matcher(raw.trim());
        if (!m.find()) {
            return 0L;
        }
        String digitsOnly = m.group(1).replaceAll("[^0-9]", "");
        if (digitsOnly.isEmpty()) {
            return 0L;
        }
        long val = Long.parseLong(digitsOnly);
        String suffix = m.group(2);
        if (suffix != null) {
            if ("k".equalsIgnoreCase(suffix)) {
                val *= 1_000L;
            } else if ("m".equalsIgnoreCase(suffix)) {
                val *= 1_000_000L;
            }
        }
        return Math.max(0L, val);
    }

    public static boolean isPercentDiscount(String raw) {
        return raw != null && raw.contains("%");
    }

    public static double parsePercentValue(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0.0;
        }
        Matcher m = PERCENT_PATTERN.matcher(raw.trim());
        if (!m.find()) {
            return 0.0;
        }
        try {
            return Double.parseDouble(m.group(1));
        } catch (NumberFormatException ex) {
            return 0.0;
        }
    }

    public static String resolveVoucherType(Voucher voucher) {
        if (voucher == null) return "discount";
        String code = voucher.getCode() != null ? voucher.getCode().toUpperCase(Locale.ROOT) : "";
        String badge = voucher.getBadge() != null ? voucher.getBadge().toUpperCase(Locale.ROOT) : "";
        return (code.contains("SHIP") || badge.contains("FREESHIP")) ? "freeship" : "discount";
    }

    /**
     * Tính số tiền giảm thực tế có xét trần maxDiscount (nếu là %) và không vượt quá giá trị đơn đủ điều kiện.
     */
    public static long computeDiscountAmount(Voucher voucher, long subtotal, long eligibleItemSubtotal) {
        if (voucher == null || voucher.getDiscount() == null || voucher.getDiscount().isBlank()) {
            return 0L;
        }
        String rawDiscount = voucher.getDiscount().trim();
        long baseForPct = eligibleItemSubtotal > 0 ? eligibleItemSubtotal : subtotal;
        long amount;
        if (isPercentDiscount(rawDiscount)) {
            double pct = parsePercentValue(rawDiscount);
            amount = Math.round(Math.max(0L, baseForPct) * (pct / 100.0));
            if (voucher.getMaxDiscount() != null && voucher.getMaxDiscount() > 0) {
                amount = Math.min(amount, voucher.getMaxDiscount());
            }
        } else {
            amount = parseAmountVnd(rawDiscount);
        }
        if ("discount".equals(resolveVoucherType(voucher)) && baseForPct > 0) {
            amount = Math.min(amount, baseForPct);
        }
        return Math.max(0L, amount);
    }

    /**
     * Kiểm tra hạn sử dụng ("dd/MM/yyyy" hoặc "HSD: dd/MM/yyyy"). Nếu thiếu hoặc không parse được thì coi như còn hạn.
     */
    public static boolean isExpired(String expText, LocalDate today) {
        if (expText == null || expText.isBlank()) {
            return false;
        }
        Matcher m = DATE_PATTERN.matcher(expText.trim());
        if (!m.find()) {
            return false;
        }
        try {
            LocalDate expDate = LocalDate.parse(m.group(1), DMY_FMT);
            return expDate.isBefore(today != null ? today : LocalDate.now());
        } catch (Exception ex) {
            return false;
        }
    }

    public static String normalizeCert(String cert) {
        if (cert == null || cert.isBlank()) return "";
        return cert.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    public static boolean matchesCert(String applicableCert, Collection<String> itemCerts) {
        String req = normalizeCert(applicableCert);
        if (req.isEmpty()) {
            return true;
        }
        if (itemCerts == null || itemCerts.isEmpty()) {
            return true; // Caller did not filter by certs
        }
        for (String cert : itemCerts) {
            String norm = normalizeCert(cert);
            if (!norm.isEmpty() && (norm.equals(req) || norm.contains(req))) {
                return true;
            }
        }
        return false;
    }

    /**
     * Tách chính xác từng mã voucher đã dùng từ các chuỗi voucherUsed trên đơn không bị hủy
     * (tránh đụng độ prefix như FREESHIP vs FREESHIP25).
     */
    public static List<String> extractDistinctUsedCodes(Collection<String> rawVoucherStrings) {
        if (rawVoucherStrings == null || rawVoucherStrings.isEmpty()) {
            return List.of();
        }
        Set<String> codes = new LinkedHashSet<>();
        for (String raw : rawVoucherStrings) {
            if (raw == null || raw.isBlank()) continue;
            for (String part : raw.toUpperCase(Locale.ROOT).split("[+,;]")) {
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
        return new ArrayList<>(codes);
    }
}
