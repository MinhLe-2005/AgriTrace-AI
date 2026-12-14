import type { ApiVoucher } from "@/services/catalog.service";
import {
  formatLoyaltyTierLabel,
  loyaltyTierRank,
  meetsLoyaltyTier,
  normalizeLoyaltyTier,
} from "@/lib/loyalty-points";

export type VoucherCategory = "freeship" | "discount";

export type VoucherEvalStatus =
  | "ELIGIBLE"
  | "NEEDS_MORE_SPEND"
  | "TIER_LOCKED"
  | "FIRST_ORDER_ONLY"
  | "CERT_MISMATCH"
  | "ALREADY_USED"
  | "EXPIRED";

export type VoucherOrderItemSnapshot = {
  cert?: string | null;
  subtotal: number;
};

export type VoucherEvalContext = {
  subtotal: number;
  shippingFee: number;
  items: VoucherOrderItemSnapshot[];
  userTier?: string | null;
  firstOrderEligible: boolean;
  usedCodes: string[];
};

export type EvaluatedVoucher = {
  voucher: ApiVoucher;
  code: string;
  category: VoucherCategory;
  status: VoucherEvalStatus;
  eligible: boolean;
  stubValue: string;
  stubSubLabel: string;
  minOrder: number;
  maxDiscount: number | null;
  minTier: string;
  firstOrderOnly: boolean;
  applicableCert: string | null;
  expDisplay: string;
  estimatedDiscount: number;
  eligibleSubtotal: number;
  shortfallAmount: number;
  progressPct: number;
  reasonText: string | null;
  conditionTags: string[];
};

export function parseVoucherMoneyVnd(raw?: string | null): number {
  const text = (raw || "").trim();
  if (!text) return 0;
  const m = text.match(/([0-9][0-9.,]*)\s*([kKmM])?/);
  if (!m) return 0;
  const digits = m[1].replace(/[^0-9]/g, "");
  if (!digits) return 0;
  let val = Number(digits);
  if (!Number.isFinite(val)) return 0;
  const suffix = (m[2] || "").toLowerCase();
  if (suffix === "k") val *= 1000;
  else if (suffix === "m") val *= 1000000;
  return Math.max(0, val);
}

export function isPercentVoucherDiscount(raw?: string | null): boolean {
  return Boolean(raw && raw.includes("%"));
}

export function parseVoucherPercent(raw?: string | null): number {
  if (!raw) return 0;
  const m = raw.trim().match(/([0-9]+(?:\.[0-9]+)?)\s*%/);
  if (!m) return 0;
  const num = Number(m[1]);
  return Number.isFinite(num) ? num : 0;
}

export function extractVoucherExpDisplay(exp?: string | null): string {
  const clean = (exp || "").replace(/^HSD:\s*/i, "").trim();
  return clean || "31/12/2026";
}

export function isVoucherExpired(exp?: string | null, today = new Date()): boolean {
  if (!exp) return false;
  const m = exp.trim().match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return false;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const expDate = new Date(year, month - 1, day, 23, 59, 59, 999);
  if (Number.isNaN(expDate.getTime())) return false;
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);
  return expDate < startOfToday;
}

export function resolveVoucherCategory(v: Pick<ApiVoucher, "code" | "badge">): VoucherCategory {
  const code = (v.code || "").toUpperCase();
  const badge = (v.badge || "").toUpperCase();
  return code.includes("SHIP") || badge.includes("FREESHIP") ? "freeship" : "discount";
}

function normalizeCertCode(cert?: string | null): string {
  return (cert || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function itemMatchesVoucherCert(itemCert?: string | null, applicableCert?: string | null): boolean {
  const req = normalizeCertCode(applicableCert);
  if (!req) return true;
  const norm = normalizeCertCode(itemCert);
  return Boolean(norm && (norm === req || norm.includes(req)));
}

export function formatShortVnd(amount: number): string {
  if (amount >= 1000 && amount % 1000 === 0) {
    return `${amount / 1000}K`;
  }
  return `${amount.toLocaleString("vi-VN")}đ`;
}

export function evaluateVoucher(v: ApiVoucher, ctx: VoucherEvalContext): EvaluatedVoucher {
  const code = (v.code || "").trim().toUpperCase();
  const category = resolveVoucherCategory(v);
  const minOrder = parseVoucherMoneyVnd(v.minOrder);
  const maxDiscount = v.maxDiscount && v.maxDiscount > 0 ? Number(v.maxDiscount) : null;
  const minTier = normalizeLoyaltyTier(v.minTier);
  const firstOrderOnly = Boolean(v.firstOrderOnly);
  const applicableCert = v.applicableCert ? v.applicableCert.trim().toUpperCase() : null;
  const expDisplay = extractVoucherExpDisplay(v.exp);
  const isPct = isPercentVoucherDiscount(v.discount);
  const pctValue = isPct ? parseVoucherPercent(v.discount) : 0;
  const fixedDiscount = isPct ? 0 : parseVoucherMoneyVnd(v.discount);

  const stubValue =
    category === "freeship"
      ? "FREE"
      : isPct
      ? `-${pctValue}%`
      : `-${formatShortVnd(fixedDiscount)}`;
  const stubSubLabel =
    category === "freeship"
      ? `Tối đa ${formatShortVnd(fixedDiscount || 25000)}`
      : loyaltyTierRank(minTier) > 1
      ? `Hạng ${minTier}`
      : "Giảm giá";

  const certMatchedItems = applicableCert
    ? ctx.items.filter((it) => itemMatchesVoucherCert(it.cert, applicableCert))
    : ctx.items;
  const certMatchedSubtotal = certMatchedItems.reduce((sum, it) => sum + Math.max(0, it.subtotal), 0);
  const scopedSubtotal = applicableCert ? certMatchedSubtotal : Math.max(0, ctx.subtotal);

  let rawDiscount = isPct ? Math.round(scopedSubtotal * (pctValue / 100)) : fixedDiscount;
  if (isPct && maxDiscount) {
    rawDiscount = Math.min(rawDiscount, maxDiscount);
  }
  const estimatedDiscount =
    category === "freeship"
      ? Math.min(rawDiscount || 25000, Math.max(0, ctx.shippingFee))
      : Math.min(rawDiscount, Math.max(0, scopedSubtotal));

  const expired = isVoucherExpired(v.exp);
  const alreadyUsed = ctx.usedCodes.some((c) => c.toUpperCase() === code);
  const userTier = normalizeLoyaltyTier(ctx.userTier);
  const tierOk = meetsLoyaltyTier(userTier, minTier);
  const certOk = !applicableCert || certMatchedItems.length > 0;
  const spendOk = scopedSubtotal >= minOrder;

  let status: VoucherEvalStatus = "ELIGIBLE";
  let reasonText: string | null = null;

  if (expired) {
    status = "EXPIRED";
    reasonText = `Đã hết hạn (${expDisplay})`;
  } else if (alreadyUsed) {
    status = "ALREADY_USED";
    reasonText = "Đã dùng (1/1 lượt/tài khoản)";
  } else if (firstOrderOnly && !ctx.firstOrderEligible) {
    status = "FIRST_ORDER_ONLY";
    reasonText = "Chỉ áp dụng cho đơn hàng đầu tiên";
  } else if (!tierOk) {
    status = "TIER_LOCKED";
    reasonText = `Dành cho ${formatLoyaltyTierLabel(minTier)} trở lên (hiện tại: ${userTier})`;
  } else if (!certOk) {
    status = "CERT_MISMATCH";
    reasonText = `Chỉ áp dụng cho nông sản chuẩn ${applicableCert}`;
  } else if (!spendOk) {
    status = "NEEDS_MORE_SPEND";
    const gap = Math.max(0, minOrder - scopedSubtotal);
    reasonText = applicableCert
      ? `Mua thêm ${gap.toLocaleString("vi-VN")} đ hàng ${applicableCert} để dùng`
      : `Mua thêm ${gap.toLocaleString("vi-VN")} đ để áp dụng`;
  }

  const shortfallAmount = status === "NEEDS_MORE_SPEND" ? Math.max(0, minOrder - scopedSubtotal) : 0;
  const progressPct = minOrder > 0 ? Math.min(100, Math.round((scopedSubtotal / minOrder) * 100)) : 100;

  const conditionTags: string[] = [];
  if (minOrder > 0) {
    conditionTags.push(`Đơn tối thiểu ${minOrder.toLocaleString("vi-VN")} đ`);
  } else {
    conditionTags.push("Không yêu cầu đơn tối thiểu");
  }
  if (isPct && maxDiscount) {
    conditionTags.push(`Giảm tối đa ${maxDiscount.toLocaleString("vi-VN")} đ`);
  }
  if (loyaltyTierRank(minTier) > 1) {
    conditionTags.push(`Từ hạng ${minTier}`);
  }
  if (firstOrderOnly) {
    conditionTags.push("Đơn đầu tiên");
  }
  if (applicableCert) {
    conditionTags.push(`Chỉ hàng ${applicableCert}`);
  }
  if (v.ownerEmail) {
    conditionTags.push("Mã đổi điểm của bạn");
  }

  return {
    voucher: v,
    code,
    category,
    status,
    eligible: status === "ELIGIBLE",
    stubValue,
    stubSubLabel,
    minOrder,
    maxDiscount,
    minTier,
    firstOrderOnly,
    applicableCert,
    expDisplay,
    estimatedDiscount,
    eligibleSubtotal: scopedSubtotal,
    shortfallAmount,
    progressPct,
    reasonText,
    conditionTags,
  };
}

export function sortEvaluatedVouchers(list: EvaluatedVoucher[]): EvaluatedVoucher[] {
  const priority = (ev: EvaluatedVoucher): number => {
    switch (ev.status) {
      case "ELIGIBLE":
        return 0;
      case "NEEDS_MORE_SPEND":
        return 1;
      case "CERT_MISMATCH":
        return 2;
      case "TIER_LOCKED":
        return 3;
      case "FIRST_ORDER_ONLY":
        return 4;
      case "ALREADY_USED":
        return 5;
      case "EXPIRED":
        return 6;
    }
  };
  return [...list].sort((a, b) => {
    const pDiff = priority(a) - priority(b);
    if (pDiff !== 0) return pDiff;
    if (a.eligible && b.eligible) {
      return b.estimatedDiscount - a.estimatedDiscount;
    }
    if (a.status === "NEEDS_MORE_SPEND" && b.status === "NEEDS_MORE_SPEND") {
      return a.shortfallAmount - b.shortfallAmount;
    }
    return a.minOrder - b.minOrder;
  });
}
