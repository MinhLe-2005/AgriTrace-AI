export const TIER_ORDER = ["BRONZE", "SILVER", "GOLD", "DIAMOND"] as const;

export function normalizeLoyaltyTier(tier?: string | null): string {
  const upper = (tier || "BRONZE").trim().toUpperCase();
  if (upper === "SILVER" || upper === "BẠC" || upper === "BAC") return "SILVER";
  if (upper === "GOLD" || upper === "VÀNG" || upper === "VANG") return "GOLD";
  if (upper === "DIAMOND" || upper === "KIM CƯƠNG" || upper === "KIM CUONG") return "DIAMOND";
  return "BRONZE";
}

export function loyaltyTierRank(tier?: string | null): number {
  switch (normalizeLoyaltyTier(tier)) {
    case "SILVER":
      return 2;
    case "GOLD":
      return 3;
    case "DIAMOND":
      return 4;
    default:
      return 1;
  }
}

export function meetsLoyaltyTier(userTier?: string | null, minTier?: string | null): boolean {
  return loyaltyTierRank(userTier) >= loyaltyTierRank(minTier);
}

export function formatLoyaltyTierLabel(tier?: string | null): string {
  switch (normalizeLoyaltyTier(tier)) {
    case "SILVER":
      return "SILVER (Bạc)";
    case "GOLD":
      return "GOLD (Vàng)";
    case "DIAMOND":
      return "DIAMOND (Kim Cương)";
    default:
      return "BRONZE (Đồng)";
  }
}

/**
 * Công thức thống nhất toàn hệ thống (ngoài thẻ, Mua Ngay, Giỏ hàng, Backend):
 * 10.000 đ giá trị tiền hàng thực trả (không tính phí giao hàng) = 1 điểm cơ bản × hệ số hạng.
 */
export function calculateAgriClubPoints(eligibleProductVnd: number, multiplier = 1.0): number {
  if (!Number.isFinite(eligibleProductVnd) || eligibleProductVnd <= 0) {
    return 0;
  }
  const basePoints = Math.max(1, Math.floor(eligibleProductVnd / 10000));
  const safeMult = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1.0;
  return Math.max(1, Math.round(basePoints * safeMult));
}

export function formatVoucherMoneyOrPct(raw?: string | null): string {
  const text = (raw || "").trim();
  if (!text) return "0 đ";
  if (text.endsWith("%")) return text;
  const digits = text.replace(/[^0-9]/g, "");
  if (!digits) return text;
  return `${Number(digits).toLocaleString("vi-VN")} đ`;
}
