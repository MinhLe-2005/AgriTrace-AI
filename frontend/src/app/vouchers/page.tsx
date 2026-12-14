"use client";

import { Award, CheckCircle2, Clock, Copy, Sparkles, Tag, Ticket } from "lucide-react";
import Link from "next/link";
import { useState, useEffect } from "react";
import { catalogService, type ApiVoucher } from "@/services/catalog.service";
import { loyaltyService } from "@/services/loyalty.service";
import { getApiErrorMessage } from "@/lib/api";
import { formatLoyaltyTierLabel, formatVoucherMoneyOrPct, meetsLoyaltyTier, normalizeLoyaltyTier } from "@/lib/loyalty-points";
import { extractVoucherExpDisplay, parseVoucherMoneyVnd } from "@/lib/voucher-rules";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";
import { cn } from "@/utils/cn";

type VoucherCategory = "shipping" | "discount" | "vip";

type VoucherCardModel = {
  code: string;
  category: VoucherCategory;
  title: string;
  discountText: string;
  shortDiscount: string;
  minOrder: string;
  minTier: string;
  maxDiscount: number | null;
  firstOrderOnly: boolean;
  applicableCert: string | null;
  expiry: string;
  tag: string;
  theme: {
    stubBg: string;
    accent: string;
  };
};

function mapApiVoucherToCard(v: ApiVoucher): VoucherCardModel {
  const code = v.code.toUpperCase();
  const minTier = normalizeLoyaltyTier(v.minTier);
  const isShipping = code.includes("SHIP") || String(v.badge || "").toUpperCase().includes("FREESHIP");
  const isVip = minTier !== "BRONZE" || code.startsWith("VIP");
  const category: VoucherCategory = isShipping ? "shipping" : isVip ? "vip" : "discount";
  const d = (v.discount || "").trim();
  const shortDiscount = isShipping
    ? "25K"
    : d.endsWith("%")
    ? d
    : `${Math.round(Number(d.replace(/[^0-9]/g, "")) / 1000) || 10}K`;

  const minOrderNum = parseVoucherMoneyVnd(v.minOrder);
  return {
    code,
    category,
    title: v.title,
    discountText: d.endsWith("%") ? `Giảm ${d.replace(/[^0-9.%]/g, "")}` : `Giảm ${formatVoucherMoneyOrPct(d)}`,
    shortDiscount,
    minOrder: minOrderNum > 0 ? `${minOrderNum.toLocaleString("vi-VN")} đ` : "Từ 0 đ",
    minTier,
    maxDiscount: v.maxDiscount && v.maxDiscount > 0 ? Number(v.maxDiscount) : null,
    firstOrderOnly: Boolean(v.firstOrderOnly),
    applicableCert: v.applicableCert ? v.applicableCert.trim().toUpperCase() : null,
    expiry: extractVoucherExpDisplay(v.exp),
    tag: isShipping ? "Freeship" : isVip ? `Hạng ${minTier}` : v.badge || "Giảm giá",
    theme: isShipping
      ? { stubBg: "from-emerald-600 to-teal-700", accent: "text-emerald-700 bg-emerald-50 border-emerald-200" }
      : isVip
      ? { stubBg: "from-yellow-600 to-amber-700", accent: "text-amber-800 bg-amber-50 border-amber-300" }
      : { stubBg: "from-rose-600 to-red-700", accent: "text-red-700 bg-rose-50 border-rose-200" },
  };
}

export default function VouchersPage() {
  const { user } = useAuthStore();
  const [claimedCodes, setClaimedCodes] = useState<string[]>([]);
  const [walletPersonalVouchers, setWalletPersonalVouchers] = useState<ApiVoucher[]>([]);
  const [floorVouchers, setFloorVouchers] = useState<VoucherCardModel[]>([]);
  const [userTier, setUserTier] = useState<string>("BRONZE");
  const [activeCategory, setActiveCategory] = useState<"all" | VoucherCategory>("all");
  const [customCode, setCustomCode] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      catalogService.getVouchers(user?.email).catch(() => []),
      user?.email ? catalogService.getWalletVouchers(user.email).catch(() => []) : Promise.resolve([]),
      user?.email ? loyaltyService.getLoyaltyMe(user.email).catch(() => null) : Promise.resolve(null),
    ])
      .then(([allActive, wallet, loyalty]) => {
        const publicCards = (allActive || [])
          .filter((v) => !v.ownerEmail)
          .map(mapApiVoucherToCard);
        setFloorVouchers(publicCards);
        const walletList = wallet || [];
        setWalletPersonalVouchers(walletList.filter((v) => Boolean(v.ownerEmail)));
        setClaimedCodes(walletList.map((v) => v.code.toUpperCase()));
        setUserTier(normalizeLoyaltyTier(loyalty?.tier));
      })
      .finally(() => setLoading(false));
  }, [user?.email]);

  async function handleClaim(card: VoucherCardModel) {
    if (!user?.email) {
      toast.error("Vui lòng đăng nhập tài khoản để lưu voucher vào ví!");
      return;
    }
    if (!meetsLoyaltyTier(userTier, card.minTier)) {
      toast.error(`Mã [${card.code}] yêu cầu từ hạng ${formatLoyaltyTierLabel(card.minTier)} trở lên!`);
      return;
    }
    const clean = card.code.trim().toUpperCase();
    if (claimedCodes.includes(clean)) {
      toast.info(`Mã [${clean}] đã có sẵn trong ví của bạn!`);
      return;
    }
    try {
      await catalogService.saveVoucherToWallet(clean, user.email);
      setClaimedCodes((prev) => Array.from(new Set([...prev, clean])));
      toast.success(`Đã lưu mã [${clean}] vào ví tài khoản thành công!`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err));
    }
  }

  async function handleApplyCustomCode(e: React.FormEvent) {
    e.preventDefault();
    if (!user?.email) {
      toast.error("Vui lòng đăng nhập tài khoản để lưu voucher!");
      return;
    }
    const clean = customCode.trim().toUpperCase();
    if (!clean) return;

    if (claimedCodes.includes(clean)) {
      toast.info(`Mã [${clean}] đã có sẵn trong ví!`);
      return;
    }
    try {
      await catalogService.saveVoucherToWallet(clean, user.email);
      setClaimedCodes((prev) => Array.from(new Set([...prev, clean])));
      toast.success(`Đã lưu thành công mã ưu đãi [${clean}] vào ví!`);
      setCustomCode("");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err));
    }
  }

  function handleCopy(code: string) {
    navigator.clipboard?.writeText(code);
    toast.success(`Đã sao chép mã ${code}!`);
  }

  const filteredVouchers = floorVouchers.filter((v) => {
    if (activeCategory === "all") return true;
    return v.category === activeCategory;
  });

  const shippingCount = floorVouchers.filter((v) => v.category === "shipping").length;
  const discountCount = floorVouchers.filter((v) => v.category === "discount").length;
  const vipCount = floorVouchers.filter((v) => v.category === "vip").length;

  return (
    <div className="bg-[#FBF9F5] text-[#16261E] min-h-screen py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
        {/* ── Breadcrumb ── */}
        <div className="flex items-center gap-2 text-xs text-stone-500">
          <Link href="/" className="hover:text-[#166534] transition-colors">
            Trang chủ
          </Link>
          <span>/</span>
          <span className="font-semibold text-[#16261E]">Mã ưu đãi & Voucher</span>
        </div>

        {/* ── Hero Banner (Warm Botanical Editorial Style) ── */}
        <div className="bg-gradient-to-r from-[#16261E] via-[#1B3326] to-[#16261E] border border-[#243B2E] text-white rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-amber-300/10 to-transparent pointer-events-none" />

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/30 text-xs font-mono font-bold text-amber-300">
                <Sparkles size={13} />
                <span>KHO ƯU ĐÃI NÔNG SẢN SẠCH AGRITRACE</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight">
                Mã Giảm Giá & Miễn Phí Vận Chuyển
              </h1>
              <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
                Lưu ngay các mã ưu đãi do AgriTrace phát hành để áp dụng khi thanh toán đơn hàng nông sản VietGAP.
                Mã sau khi lưu sẽ tự động xuất hiện trong giỏ hàng của bạn.
              </p>
            </div>

            {/* Quick action: Link to Customer Wallet */}
            <div className="flex flex-wrap items-center gap-3">
              {user?.email ? (
                <Link
                  href="/dashboard/customer?tab=vouchers"
                  className="px-4 py-2.5 rounded-xl bg-amber-300 text-[#16261E] hover:bg-amber-200 text-xs font-bold transition-all flex items-center gap-2 shadow-sm"
                >
                  <Ticket size={15} className="text-[#16261E]" />
                  <span>Ví voucher của tôi ({claimedCodes.length})</span>
                </Link>
              ) : (
                <Link
                  href="/login"
                  className="px-4 py-2.5 rounded-xl bg-amber-300 text-[#16261E] hover:bg-amber-200 text-xs font-bold transition-all flex items-center gap-2 shadow-sm"
                >
                  <Ticket size={15} className="text-[#16261E]" />
                  <span>Đăng nhập xem ví voucher</span>
                </Link>
              )}
              <Link
                href="/loyalty"
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-semibold transition-all flex items-center gap-2"
              >
                <Award size={15} className="text-amber-300" />
                <span>Đổi điểm lấy mã</span>
              </Link>
            </div>
          </div>

          {/* Quick Input Box */}
          <div className="mt-6 pt-5 border-t border-white/15 max-w-lg">
            <form onSubmit={handleApplyCustomCode} className="flex gap-2">
              <div className="relative flex-1">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-amber-300">
                  <Tag size={15} />
                </div>
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  placeholder="Nhập mã voucher được phát hành (ví dụ: AGRI30)..."
                  className="w-full h-10 pl-9 pr-3 text-xs font-mono uppercase font-medium rounded-xl bg-white/10 border border-white/20 text-white placeholder-emerald-200/60 outline-none focus:bg-white/20 focus:border-amber-300 transition-all"
                />
              </div>
              <button
                type="submit"
                className="px-4 h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#16261E] text-xs font-bold transition-colors shrink-0"
              >
                Lưu Mã
              </button>
            </form>
          </div>
        </div>

        {/* ── Category Filters ── */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
          {(
            [
              { key: "all", label: "Tất cả ưu đãi", count: floorVouchers.length },
              { key: "shipping", label: "Miễn phí vận chuyển", count: shippingCount },
              { key: "discount", label: "Mã giảm giá", count: discountCount },
              { key: "vip", label: "Đặc quyền hội viên", count: vipCount },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveCategory(tab.key)}
              className={cn(
                "px-3.5 py-2 rounded-xl font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer",
                activeCategory === tab.key
                  ? "bg-[#16261E] text-amber-300 shadow-xs"
                  : "bg-white border border-[#E4DFD5] text-stone-600 hover:bg-[#F6F3EC]"
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold",
                  activeCategory === tab.key
                    ? "bg-amber-400/20 text-amber-200"
                    : "bg-[#F6F3EC] text-stone-500"
                )}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Action Bar */}
        {walletPersonalVouchers.length > 0 && (
          <div className="mb-4 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-emerald-950">
              <strong className="block text-sm">Bạn có {walletPersonalVouchers.length} mã voucher đã đổi từ điểm AgriClub trong ví</strong>
              <span className="text-emerald-800">
                Mã: {walletPersonalVouchers.map((v) => v.code).join(", ")} — Sẵn sàng áp dụng ngay khi đặt hàng tại Giỏ hàng.
              </span>
            </div>
            <Link
              href="/cart"
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors shrink-0"
            >
              Dùng ngay tại Giỏ hàng →
            </Link>
          </div>
        )}

        {/* ── Voucher Tickets Grid (Live DB Managed by Admin) ── */}
        {loading ? (
          <div className="p-10 text-center text-xs text-stone-400">Đang tải danh sách mã ưu đãi từ hệ thống…</div>
        ) : filteredVouchers.length === 0 ? (
          <div className="bento-card p-10 text-center text-xs text-stone-400">
            Hiện chưa có mã ưu đãi nào đang mở trong danh mục này.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredVouchers.map((v) => {
              const isClaimed = claimedCodes.includes(v.code);
              const tierLocked = Boolean(user?.email && !meetsLoyaltyTier(userTier, v.minTier));
              return (
                <div
                  key={v.code}
                  className="bento-card flex flex-col sm:flex-row overflow-hidden relative group"
                >
                  {/* Left Ticket Stub */}
                  <div
                    className={cn(
                      "sm:w-36 bg-gradient-to-br p-4 sm:p-5 flex flex-col justify-between items-center text-center text-white relative shrink-0",
                      v.theme.stubBg
                    )}
                  >
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-full bg-white/20">
                        {v.tag}
                      </span>
                      <div className="text-2xl sm:text-3xl font-black tracking-tight mt-2">
                        {v.shortDiscount}
                      </div>
                      <span className="text-[11px] block font-medium opacity-90">OFF</span>
                    </div>

                    <div className="hidden sm:flex items-center gap-1 text-[10px] opacity-80 pt-3">
                      <Ticket size={12} />
                      <span>AgriVoucher</span>
                    </div>

                    <div className="hidden sm:block absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#f8faf8] border-l border-gray-200" />
                  </div>

                  {/* Perforation Divider Line */}
                  <div className="hidden sm:block border-r border-dashed border-gray-200 my-3" />

                  {/* Right Voucher Content */}
                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full border", v.theme.accent)}>
                          {v.discountText}
                        </span>
                        <span className="text-[11px] text-gray-400 flex items-center gap-1">
                          <Clock size={12} />
                          HSD: {v.expiry}
                        </span>
                      </div>

                      <h3 className="text-sm font-bold text-gray-900 mt-2 leading-snug">
                        {v.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mt-1.5">
                        <span>
                          Đơn tối thiểu: <strong className="text-gray-700">{v.minOrder}</strong>
                        </span>
                        {v.maxDiscount && (
                          <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                            Giảm tối đa {v.maxDiscount.toLocaleString("vi-VN")} đ
                          </span>
                        )}
                        {v.minTier !== "BRONZE" && (
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                            Từ {formatLoyaltyTierLabel(v.minTier)}
                          </span>
                        )}
                        {v.firstOrderOnly && (
                          <span className="text-[11px] font-semibold text-sky-800 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200">
                            Đơn đầu tiên
                          </span>
                        )}
                        {v.applicableCert && (
                          <span className="text-[11px] font-semibold text-lime-800 bg-lime-50 px-2 py-0.5 rounded-md border border-lime-200">
                            Chỉ hàng {v.applicableCert}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="pt-2 flex items-center justify-between gap-3 border-t border-gray-100">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-gray-800 bg-gray-100 border border-gray-200 px-2 py-1 rounded-lg">
                          {v.code}
                        </span>
                        <button
                          onClick={() => handleCopy(v.code)}
                          title="Sao chép mã"
                          className="p-1 rounded-md text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                        >
                          <Copy size={13} />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {isClaimed ? (
                          <>
                            <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                              <CheckCircle2 size={13} />
                              Đã lưu ví
                            </span>
                            <Link
                              href="/products"
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors"
                            >
                              Dùng ngay
                            </Link>
                          </>
                        ) : (
                          <button
                            onClick={() => handleClaim(v)}
                            disabled={tierLocked}
                            className={cn(
                              "px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors shadow-xs",
                              tierLocked
                                ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                                : "bg-gray-900 hover:bg-black text-white cursor-pointer"
                            )}
                          >
                            {tierLocked ? `Cần Hạng ${v.minTier}` : "Lưu Voucher"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
