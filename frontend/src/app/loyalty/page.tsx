"use client";

import { Check, CheckCircle2, Copy, Crown, Gift, History, Lock, LogIn, Sparkles, Star, Ticket, UserPlus, Wifi } from "lucide-react";
import Link from "next/link";
import { useState, useEffect } from "react";
import { loyaltyService, type LoyaltyProfile, type LoyaltyRewardItem } from "@/services/loyalty.service";
import { catalogService, type ApiVoucher } from "@/services/catalog.service";
import { getApiErrorMessage } from "@/lib/api";
import {
  formatLoyaltyTierLabel,
  formatVoucherMoneyOrPct,
  meetsLoyaltyTier,
  normalizeLoyaltyTier,
} from "@/lib/loyalty-points";
import { parseVoucherMoneyVnd } from "@/lib/voucher-rules";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";
import { cn } from "@/utils/cn";

type TierInfo = {
  key: string;
  name: string;
  threshold: number;
  mult: string;
  badgeBg: string;
  badgeBorder: string;
  textColor: string;
  perks: string[];
};

const tierList: TierInfo[] = [
  {
    key: "BRONZE",
    name: "Đồng",
    threshold: 0,
    mult: "x1.0",
    badgeBg: "bg-slate-100",
    badgeBorder: "border-slate-200",
    textColor: "text-slate-700",
    perks: [
      "Tích lũy 1 điểm cho mỗi 10.000đ chi tiêu",
      "Voucher chào mừng giảm 20.000đ đơn đầu tiên",
      "Thông báo khi nông sản yêu thích vào chính vụ",
    ],
  },
  {
    key: "SILVER",
    name: "Bạc",
    threshold: 1000000,
    mult: "x1.2",
    badgeBg: "bg-blue-50",
    badgeBorder: "border-blue-200",
    textColor: "text-blue-700",
    perks: [
      "Hệ số tích điểm x1.2 (10.000đ = 1.2 điểm)",
      "1 Voucher Miễn Phí Vận Chuyển xe lạnh / tháng",
      "Ưu tiên hỗ trợ tư vấn nguồn gốc lô hàng",
    ],
  },
  {
    key: "GOLD",
    name: "Vàng",
    threshold: 3000000,
    mult: "x1.5",
    badgeBg: "bg-amber-50",
    badgeBorder: "border-amber-200",
    textColor: "text-amber-800",
    perks: [
      "Hệ số tích điểm x1.5 (10.000đ = 1.5 điểm)",
      "2 Voucher Freeship xe lạnh + Giảm 5% đơn hàng quý",
      "Ưu tiên xuất kho xe lạnh nhanh trong vòng 2 giờ",
      "Tặng quà nông sản đặc sản sinh nhật",
    ],
  },
  {
    key: "DIAMOND",
    name: "Kim Cương",
    threshold: 7000000,
    mult: "x2.0",
    badgeBg: "bg-emerald-50",
    badgeBorder: "border-emerald-200",
    textColor: "text-emerald-800",
    perks: [
      "Hệ số tích điểm tối đa x2.0 (10.000đ = 2 điểm)",
      "3 Voucher Freeship xe lạnh + Giảm 10% trọn đời",
      "Trợ lý chăm sóc riêng 24/7 kiểm định đơn hàng",
      "Mời tham gia sự kiện thăm quan Nông Trại Xanh",
    ],
  },
];

function formatRewardShortBadge(opt: LoyaltyRewardItem): string {
  if (opt.rewardType === "FREESHIP") return "FREESHIP";
  const d = (opt.discount || "").trim();
  if (d.endsWith("%")) return `GIẢM ${d}`;
  const digits = d.replace(/[^0-9]/g, "");
  if (digits) return `GIẢM ${Number(digits).toLocaleString("vi-VN")}đ`;
  return "GIẢM TIỀN";
}

export default function LoyaltyPage() {
  const { user } = useAuthStore();
  const [profile, setProfile] = useState<LoyaltyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [redeemedVoucher, setRedeemedVoucher] = useState<ApiVoucher | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [activeVoucherTab, setActiveVoucherTab] = useState<"all" | "points" | "tier" | "promo">("all");
  const [savedCodes, setSavedCodes] = useState<string[]>([]);
  const [walletVouchers, setWalletVouchers] = useState<ApiVoucher[]>([]);
  const [redeemRewards, setRedeemRewards] = useState<LoyaltyRewardItem[]>([]);
  const [publicVouchers, setPublicVouchers] = useState<ApiVoucher[]>([]);

  async function refreshPublicAndWallet(email?: string) {
    const [rewardsList, vouchersList, profileData, walletList] = await Promise.all([
      loyaltyService.getRewards().catch(() => []),
      catalogService.getVouchers(email).catch(() => []),
      email ? loyaltyService.getLoyaltyMe(email).catch(() => null) : Promise.resolve(null),
      email ? catalogService.getWalletVouchers(email).catch(() => []) : Promise.resolve([]),
    ]);
    setRedeemRewards(rewardsList || []);
    setPublicVouchers((vouchersList || []).filter((v) => !v.ownerEmail));
    setProfile(email ? profileData || null : null);
    setWalletVouchers(walletList || []);
    setSavedCodes((walletList || []).map((v) => v.code.toUpperCase()));
  }

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        await refreshPublicAndWallet(user?.email);
      } catch (err) {
        console.error("Error loading loyalty profile:", err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [user?.email]);

  const isLoggedIn = Boolean(user?.email);
  const currentPoints = profile?.currentPoints ?? 0;
  const totalSpent = profile?.totalSpent ?? 0;
  const tierKey = normalizeLoyaltyTier(profile?.tier);
  const pointsMultiplier = profile?.pointsMultiplier ?? 1.0;
  const progressPercent = profile?.progressPercent ?? 0;
  const nextTier = profile?.nextTier ?? "SILVER";
  const nextTierThreshold = profile?.nextTierThreshold ?? 1000000;
  const transactions = profile?.recentTransactions ?? [];

  async function handleRedeem(item: LoyaltyRewardItem) {
    if (!user?.email) {
      toast.error("Vui lòng đăng nhập tài khoản để đổi điểm lấy voucher!");
      return;
    }
    if (!meetsLoyaltyTier(tierKey, item.minTier)) {
      toast.error(`Gói "${item.title}" yêu cầu từ hạng ${formatLoyaltyTierLabel(item.minTier)} trở lên!`);
      return;
    }
    if (currentPoints < item.pointsCost) {
      toast.error(`Bạn chưa đủ điểm! Cần ${item.pointsCost} điểm (Hiện có: ${currentPoints} điểm).`);
      return;
    }

    try {
      setIsRedeeming(true);
      const voucher = await loyaltyService.redeemVoucher(
        item.pointsCost,
        item.rewardType,
        item.title,
        user.email,
        item.id
      );
      setRedeemedVoucher(voucher);
      toast.success(`Đổi thành công "${item.title}" (-${item.pointsCost} điểm)! Mã [${voucher.code}] đã được lưu vào ví của bạn.`);

      await refreshPublicAndWallet(user.email);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setIsRedeeming(false);
    }
  }

  async function handleClaimPerk(voucher: ApiVoucher) {
    if (!user?.email) {
      toast.error("Vui lòng đăng nhập để lưu mã ưu đãi vào ví!");
      return;
    }
    if (!meetsLoyaltyTier(tierKey, voucher.minTier)) {
      toast.error(`Mã [${voucher.code}] yêu cầu từ hạng ${formatLoyaltyTierLabel(voucher.minTier)} trở lên!`);
      return;
    }
    const clean = voucher.code.trim().toUpperCase();
    if (savedCodes.includes(clean)) {
      toast.info(`Mã ${clean} đã có trong ví voucher của bạn!`);
      return;
    }
    try {
      await catalogService.saveVoucherToWallet(clean, user.email);
      await refreshPublicAndWallet(user.email);
      toast.success(`Đã lưu "${voucher.title}" (Mã: ${clean}) vào ví voucher của bạn!`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err));
    }
  }

  function handleCopy(code: string) {
    navigator.clipboard?.writeText(code);
    setCopiedCode(true);
    toast.success(`Đã sao chép mã ${code} vào bộ nhớ tạm!`);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  return (
    <div className="bg-[#FBF9F5] text-[#16261E] min-h-screen py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* ── Breadcrumb ── */}
        <div className="flex items-center gap-2 text-xs text-stone-500">
          <Link href="/" className="hover:text-[#166534] transition-colors">
            Trang chủ
          </Link>
          <span>/</span>
          <span className="font-semibold text-[#16261E]">Hội viên AgriClub</span>
        </div>

        {/* ── Page Header ── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#16261E] tracking-tight flex items-center gap-2.5">
              <span>Hội Viên Thân Thiết & Tích Điểm</span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-100/80 text-amber-900 border border-amber-300">
                AgriClub
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-stone-600 mt-1">
              Tích lũy điểm thưởng tự động trên mỗi đơn hàng nông sản, tận hưởng chiết khấu độc quyền và ưu tiên vận chuyển xe lạnh.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
            <Link
              href="/vouchers"
              className="px-3.5 py-2 rounded-xl bg-[#16261E] hover:bg-[#1E3328] text-amber-300 text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
              title="Xem tất cả mã giảm giá nông sản trên toàn sàn"
            >
              <Gift size={14} />
              <span>Kho Mã Giảm Giá</span>
            </Link>

            {isLoggedIn ? (
              <Link
                href="/dashboard/customer?tab=vouchers"
                className="px-3.5 py-2 rounded-xl bg-white border border-[#E4DFD5] text-[#16261E] hover:bg-[#F6F3EC] text-xs font-bold transition-colors flex items-center gap-1.5 shadow-2xs whitespace-nowrap"
                title="Xem các voucher đã lưu vào ví của tài khoản"
              >
                <Ticket size={14} className="text-[#166534]" />
                <span>Ví Voucher Của Tôi</span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors flex items-center gap-1.5 shadow-2xs whitespace-nowrap"
                title="Đăng nhập để xem ví điểm và voucher cá nhân"
              >
                <LogIn size={14} />
                <span>Đăng Nhập Hội Viên</span>
              </Link>
            )}
          </div>
        </div>

        {/* ── Digital VIP Membership Card ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Card Presentation */}
          <div className="lg:col-span-2 relative rounded-3xl p-6 sm:p-8 text-white shadow-2xl overflow-hidden bg-gradient-to-tr from-[#16261E] via-[#1B3326] to-[#12241B] border border-[#243B2E] flex flex-col justify-between min-h-[250px]">
            <div className="absolute right-0 top-0 bottom-0 w-1/2 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-amber-400/10 via-emerald-300/5 to-transparent pointer-events-none" />

            {/* Top Row: Brand & Chip */}
            <div className="flex items-center justify-between relative z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-400 to-amber-600 text-black flex items-center justify-center font-black text-sm shadow-md">
                  <Crown size={18} className="text-black" />
                </div>
                <div>
                  <span className="font-extrabold text-sm tracking-wide block">AgriTrace VIP</span>
                  <span className="text-[10px] text-emerald-200 tracking-widest uppercase">Thẻ Hội Viên Điện Tử</span>
                </div>
              </div>

              <div className="flex items-center gap-2 text-emerald-200/80">
                <Wifi size={18} className="rotate-90" />
                <span className="text-[11px] font-mono tracking-wider">
                  #{isLoggedIn && profile?.membershipId ? profile.membershipId.substring(0, 8).toUpperCase() : "GUEST"}
                </span>
              </div>
            </div>

            {/* Middle: User & Tier */}
            {isLoggedIn ? (
              <div className="my-6 space-y-1 relative z-10">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-xs font-bold text-amber-300">
                  <Star size={12} className="fill-amber-400 text-amber-400" />
                  Hạng Hiện Tại: HỘI VIÊN {tierKey} ({pointsMultiplier.toFixed(1)}x Điểm)
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {profile?.fullName || user?.name || user?.email}
                </h2>
                <p className="text-xs text-emerald-200/90">
                  Email: <strong>{profile?.userEmail || user?.email}</strong> · Tích điểm: <strong>1 điểm / 10.000đ</strong>
                </p>
              </div>
            ) : (
              <div className="my-6 space-y-1.5 relative z-10">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-bold text-amber-200">
                  <Lock size={12} />
                  CHƯA ĐĂNG NHẬP · HỘI VIÊN AGRICLUB
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  Khách Vãng Lai
                </h2>
                <p className="text-xs text-emerald-100/90 leading-relaxed max-w-md">
                  Đăng nhập tài khoản để xem hạng thẻ cá nhân, số dư điểm tích lũy và đổi các mã giảm giá độc quyền.
                </p>
              </div>
            )}

            {/* Bottom Row: Spending Progress */}
            {isLoggedIn ? (
              <div className="pt-4 border-t border-white/10 space-y-2 relative z-10">
                <div className="flex justify-between items-center text-xs text-emerald-100">
                  <span>
                    Tổng chi tiêu tích lũy: <strong>{totalSpent.toLocaleString("vi-VN")} đ</strong>
                  </span>
                  <span className="font-medium text-amber-300">
                    {nextTier === "MAX"
                      ? "Đạt cấp bậc cao nhất (Kim Cương)"
                      : `Mục tiêu hạng ${nextTier}: ${nextTierThreshold.toLocaleString("vi-VN")} đ`}
                  </span>
                </div>

                <div className="w-full h-2.5 bg-black/40 rounded-full overflow-hidden p-0.5">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-200 rounded-full transition-all duration-700 shadow-sm"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {nextTier !== "MAX" && (
                  <p className="text-[11px] text-emerald-200/80">
                    Tích lũy thêm <strong>{Math.max(0, nextTierThreshold - totalSpent).toLocaleString("vi-VN")} đ</strong> nữa để nâng cấp hạng {nextTier} nhận thêm đặc quyền!
                  </p>
                )}
              </div>
            ) : (
              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100/90 relative z-10">
                <span>
                  Đăng ký thành viên mới tặng ngay <strong className="text-amber-300">+100 điểm</strong> · Tích <strong>1 điểm / 10.000đ</strong>
                </span>
                <span className="font-mono text-[11px] text-amber-200">
                  Hạng: Đồng → Bạc → Vàng → Kim Cương
                </span>
              </div>
            )}
          </div>

          {/* Points Box */}
          <div className="bento-card p-6 sm:p-7 flex flex-col justify-between space-y-4">
            {isLoggedIn ? (
              <>
                <div>
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-stone-500">
                    Ví Điểm Thưởng Của Bạn
                  </span>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-4xl sm:text-5xl font-mono font-black text-[#16261E] tracking-tight">
                      {loading ? "…" : currentPoints}
                    </span>
                    <span className="text-sm font-bold text-[#166534]">điểm khả dụng</span>
                  </div>
                  <p className="text-xs text-stone-600 mt-2 leading-relaxed">
                    Tương đương khoảng <strong>~{(currentPoints * 500).toLocaleString("vi-VN")} đ</strong> giá trị quy đổi voucher giảm giá trên giỏ hàng.
                  </p>
                </div>

                <div className="space-y-2 pt-4 border-t border-[#F0ECE1] text-xs">
                  <div className="flex items-center justify-between text-stone-600">
                    <span>Điểm trọn đời:</span>
                    <span className="font-mono font-semibold text-[#16261E]">{profile?.lifetimePoints ?? currentPoints} điểm</span>
                  </div>
                  <div className="flex items-center justify-between text-stone-600">
                    <span>Hạng thẻ:</span>
                    <span className="font-mono font-semibold text-[#166534]">{tierKey}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <a
                    href="#redeem-section"
                    className="w-full py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold text-center transition-colors shadow-xs block"
                  >
                    Đổi Điểm Lấy Voucher Ngay ↓
                  </a>
                  <Link
                    href="/vouchers"
                    className="w-full py-2 rounded-xl bg-[#F6F3EC] hover:bg-[#EFECE4] border border-[#E4DFD5] text-[#16261E] text-xs font-bold text-center transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                  >
                    <Gift size={14} className="text-amber-700" />
                    <span>Đến Kho Mã Giảm Giá Toàn Sàn →</span>
                  </Link>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-stone-500">
                    Ví Điểm Thưởng AgriClub
                  </span>
                  <div className="mt-2 flex items-center gap-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-2xl px-3.5 py-2.5">
                    <Lock size={16} className="shrink-0" />
                    <span className="text-sm font-extrabold">Chưa đăng nhập</span>
                  </div>
                  <p className="text-xs text-stone-600 leading-relaxed pt-1">
                    Vui lòng đăng nhập tài khoản để xem điểm khả dụng, theo dõi hạng thẻ và đổi voucher giảm giá khi mua hàng.
                  </p>
                </div>

                <div className="space-y-2 pt-2">
                  <Link
                    href="/login"
                    className="w-full py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold text-center transition-colors shadow-xs flex items-center justify-center gap-1.5"
                  >
                    <LogIn size={14} />
                    <span>Đăng Nhập Xem Điểm &amp; Đổi Quà</span>
                  </Link>
                  <Link
                    href="/register"
                    className="w-full py-2 rounded-xl bg-[#F6F3EC] hover:bg-[#EFECE4] border border-[#E4DFD5] text-[#16261E] text-xs font-bold text-center transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                  >
                    <UserPlus size={14} className="text-amber-700" />
                    <span>Đăng Ký Thành Viên (+100 Điểm)</span>
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>

        {/* ── Modal / Banner for Newly Redeemed Voucher ── */}
        {redeemedVoucher && (
          <div className="p-5 sm:p-6 rounded-3xl border-2 border-emerald-500 bg-emerald-50 shadow-md animate-fade-in space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <span className="text-sm font-bold text-emerald-900">
                  Chúc mừng! Bạn đã đổi thành công voucher ưu đãi
                </span>
              </div>
              <button
                onClick={() => setRedeemedVoucher(null)}
                className="text-xs text-gray-400 hover:text-gray-600"
              >
                Đóng
              </button>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-2xl bg-white border border-emerald-200">
              <div>
                <div className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
                  {redeemedVoucher.title}
                </div>
                <div className="text-lg font-black text-gray-900 mt-0.5 flex items-center gap-2 font-mono">
                  <span>{redeemedVoucher.code}</span>
                  <button
                    onClick={() => handleCopy(redeemedVoucher.code)}
                    className="p-1 rounded-md text-emerald-700 hover:bg-emerald-50 transition-colors"
                    title="Sao chép mã"
                  >
                    <Copy size={16} />
                  </button>
                </div>
                <div className="text-[11px] text-gray-500 mt-1">
                  Mức giảm: <strong>{redeemedVoucher.discount}đ</strong> · Đơn tối thiểu: <strong>{redeemedVoucher.minOrder}đ</strong> · Hạn dùng: <strong>{redeemedVoucher.exp}</strong>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={() => handleCopy(redeemedVoucher.code)}
                  className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  <Copy size={14} />
                  <span>{copiedCode ? "Đã chép!" : "Sao chép mã"}</span>
                </button>
                <Link
                  href="/dashboard/customer?tab=vouchers"
                  className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-xs font-bold transition-colors text-center"
                >
                  Xem trong Ví Voucher →
                </Link>
                <Link
                  href="/cart"
                  className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-emerald-900 text-white hover:bg-black text-xs font-bold transition-colors text-center"
                >
                  Dùng tại Giỏ hàng →
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════ */}
        {/* ── SHOPEE-STYLE REWARDS: KHO VOUCHER & ĐỔI MÃ GIẢM GIÁ ──   */}
        {/* ══════════════════════════════════════════════════════════════ */}
        <div id="redeem-section" className="scroll-mt-24 bg-white p-6 sm:p-7 rounded-3xl border border-gray-200/90 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                  <Ticket size={17} />
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold text-gray-900 tracking-tight">
                  Kho Voucher & Đổi Mã Giảm Giá Shopee Rewards
                </h2>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Lưu mã đặc quyền theo hạng thành viên hoặc đổi điểm tích lũy lấy voucher giảm giá, freeship xe lạnh trên giỏ hàng.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
              {isLoggedIn ? (
                <span className="px-3.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                  Điểm của bạn: <strong className="font-mono text-sm">{currentPoints} điểm</strong>
                </span>
              ) : (
                <Link
                  href="/login"
                  className="px-3.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 hover:bg-amber-100 text-xs font-bold transition-colors flex items-center gap-1.5"
                >
                  <LogIn size={13} />
                  <span>Đăng nhập để đổi điểm / lưu mã</span>
                </Link>
              )}
              <Link
                href="/vouchers"
                className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-colors flex items-center gap-1.5 shadow-2xs"
                title="Mở toàn bộ Kho Mã Giảm Giá"
              >
                <Gift size={13} />
                <span>Kho Voucher Toàn Sàn →</span>
              </Link>
            </div>
          </div>

          {/* Shopee Voucher Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none text-xs">
            {[
              { key: "all", label: "Tất Cả Ưu Đãi" },
              { key: "points", label: `Đổi Điểm Lấy Quà (${redeemRewards.length})` },
              { key: "tier", label: `Đặc Quyền Hạng VIP` },
              { key: "promo", label: "Mã Khuyến Mãi Sàn" },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveVoucherTab(tab.key as typeof activeVoucherTab)}
                className={cn(
                  "px-4 py-2 rounded-xl font-bold whitespace-nowrap transition-all duration-150 cursor-pointer",
                  activeVoucherTab === tab.key
                    ? "bg-emerald-800 text-white shadow-xs"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200/80 hover:text-gray-900"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Shopee-style Specimen Voucher Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 1. Admin-Managed Public & VIP Vouchers */}
            {(activeVoucherTab === "all" || activeVoucherTab === "tier" || activeVoucherTab === "promo") &&
              publicVouchers
                .filter((v) => {
                  const isVipVoucher = normalizeLoyaltyTier(v.minTier) !== "BRONZE" || v.code.toUpperCase().startsWith("VIP");
                  if (activeVoucherTab === "tier") return isVipVoucher;
                  if (activeVoucherTab === "promo") return !isVipVoucher;
                  return true;
                })
                .map((v) => {
                  const cleanCode = v.code.toUpperCase();
                  const isSaved = savedCodes.includes(cleanCode);
                  const isVipVoucher = normalizeLoyaltyTier(v.minTier) !== "BRONZE";
                  const eligibleTier = !user?.email || meetsLoyaltyTier(tierKey, v.minTier);
                  return (
                    <div
                      key={v.id || cleanCode}
                      className="relative rounded-2xl border border-gray-200/90 bg-white hover:border-amber-400 hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col sm:flex-row group"
                    >
                      {/* Left Coupon Notch Stub */}
                      <div className="sm:w-36 bg-gradient-to-br from-amber-500 to-amber-700 p-4 text-white flex sm:flex-col justify-between items-center sm:items-center text-center relative border-r border-dashed border-amber-300/40">
                        <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center font-bold">
                          {isVipVoucher ? <Crown size={18} /> : <Sparkles size={18} />}
                        </div>
                        <div className="my-1 text-center">
                          <span className="font-mono text-base sm:text-lg font-black tracking-tight block">
                            {v.badge || formatVoucherMoneyOrPct(v.discount)}
                          </span>
                          <span className="text-[10px] text-amber-100 font-medium tracking-wide uppercase">
                            {isVipVoucher ? "Đặc quyền" : "Toàn sàn"}
                          </span>
                        </div>
                        <span className="text-[9px] font-mono text-amber-200/90">
                          {cleanCode}
                        </span>
                      </div>

                      {/* Right Voucher Details */}
                      <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                v.badgeColor || (isVipVoucher ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800")
                              )}
                            >
                              {isVipVoucher ? `Từ ${formatLoyaltyTierLabel(v.minTier)}` : "Ưu đãi sàn"}
                            </span>
                            <span className="text-[10px] text-gray-400 font-mono">HSD: {v.exp}</span>
                          </div>
                          <h3 className="font-bold text-sm text-gray-900 mt-1.5">{v.title}</h3>
                          <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{v.description}</p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500 mt-1.5">
                            <span>
                              Đơn tối thiểu:{" "}
                              <strong className="text-gray-800 font-semibold">
                                {parseVoucherMoneyVnd(v.minOrder) > 0
                                  ? `${parseVoucherMoneyVnd(v.minOrder).toLocaleString("vi-VN")} đ`
                                  : "Từ 0 đ"}
                              </strong>
                            </span>
                            {v.maxDiscount && v.maxDiscount > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
                                Giảm tối đa {v.maxDiscount.toLocaleString("vi-VN")} đ
                              </span>
                            )}
                            {v.firstOrderOnly && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-semibold">
                                Đơn đầu tiên
                              </span>
                            )}
                            {v.applicableCert && (
                              <span className="px-1.5 py-0.5 rounded bg-lime-50 text-lime-800 border border-lime-200 text-[10px] font-semibold">
                                Chỉ hàng {v.applicableCert}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                            <CheckCircle2 size={13} />
                            <span>Hạng: {formatLoyaltyTierLabel(v.minTier)}</span>
                          </span>
                          {isSaved ? (
                            <Link
                              href="/products"
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-xs hover:bg-emerald-100 transition-colors flex items-center gap-1"
                            >
                              <span>Đã lưu · Dùng ngay →</span>
                            </Link>
                          ) : (
                            <button
                              onClick={() => handleClaimPerk(v)}
                              disabled={Boolean(user?.email && !eligibleTier)}
                              className={cn(
                                "px-4 py-1.5 rounded-xl font-bold text-xs transition-colors shadow-2xs",
                                user?.email && !eligibleTier
                                  ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                                  : "bg-amber-500 hover:bg-amber-600 text-white cursor-pointer"
                              )}
                            >
                              {user?.email && !eligibleTier ? `Cần Hạng ${normalizeLoyaltyTier(v.minTier)}` : "Lưu Mã Ngay"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

            {/* 2. Points Redemption Rewards (Managed by Admin) */}
            {(activeVoucherTab === "all" || activeVoucherTab === "points") &&
              redeemRewards.map((opt) => {
                const tierOk = !user?.email || meetsLoyaltyTier(tierKey, opt.minTier);
                const pointsOk = currentPoints >= opt.pointsCost;
                const canRedeem = tierOk && pointsOk;
                return (
                  <div
                    key={opt.id}
                    className="relative rounded-2xl border border-gray-200/90 bg-white hover:border-emerald-500 hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col sm:flex-row group"
                  >
                    {/* Left Coupon Notch Stub (Points Style) */}
                    <div className="sm:w-36 bg-gradient-to-br from-[#123e21] to-[#1c5d33] p-4 text-white flex sm:flex-col justify-between items-center sm:items-center text-center relative border-r border-dashed border-emerald-400/40">
                      <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center font-bold">
                        <Gift size={18} />
                      </div>
                      <div className="my-1 text-center">
                        <span className="font-mono text-base sm:text-lg font-black tracking-tight block">
                          {formatRewardShortBadge(opt)}
                        </span>
                        <span className="text-[10px] text-emerald-200 font-medium tracking-wide uppercase">
                          Đổi bằng điểm
                        </span>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-amber-300 bg-black/20 px-1.5 py-0.5 rounded">
                        {opt.pointsCost} điểm
                      </span>
                    </div>

                    {/* Right Voucher Details */}
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                            {opt.tag || "Đổi điểm"}
                          </span>
                          <span className="text-[10px] text-gray-400 font-mono">HSD: {opt.validDays || 30} ngày từ khi đổi</span>
                        </div>
                        <h3 className="font-bold text-sm text-gray-900 mt-1.5">{opt.title}</h3>
                        <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{opt.description}</p>
                        <div className="text-[11px] text-stone-500 mt-1">
                          <span>Đơn tối thiểu: </span>
                          <strong className="text-gray-800 font-semibold">{formatVoucherMoneyOrPct(opt.minOrder)}</strong>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-stone-500">
                          Yêu cầu: <strong>{formatLoyaltyTierLabel(opt.minTier)}</strong>
                        </span>
                        <button
                          onClick={() => handleRedeem(opt)}
                          disabled={!canRedeem || isRedeeming}
                          className={cn(
                            "px-4 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs",
                            canRedeem
                              ? "bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
                              : "bg-gray-200 text-gray-400 cursor-not-allowed"
                          )}
                        >
                          {isRedeeming
                            ? "Đang xử lý…"
                            : !tierOk
                            ? `Cần Hạng ${normalizeLoyaltyTier(opt.minTier)}`
                            : pointsOk
                            ? `Đổi ngay (${opt.pointsCost} điểm)`
                            : `Cần ${opt.pointsCost} điểm`}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

            {redeemRewards.length === 0 && publicVouchers.length === 0 && (
              <div className="col-span-full p-8 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-2xl">
                Admin chưa mở gói đổi điểm hoặc voucher nào vào lúc này.
              </div>
            )}
          </div>

          {walletVouchers.length > 0 && (
            <div className="pt-5 border-t border-gray-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-gray-900">
                  Ví Voucher đã lưu & đã đổi của tài khoản ({walletVouchers.length})
                </h3>
                <Link
                  href="/dashboard/customer?tab=vouchers"
                  className="text-xs font-bold text-emerald-700 hover:underline"
                >
                  Quản lý trong Ví Voucher →
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {walletVouchers.map((wv) => (
                  <div
                    key={wv.code}
                    className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/40 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-xs text-emerald-900">{wv.code}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800">
                          {wv.badge || wv.discount}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-gray-800 truncate mt-0.5">{wv.title}</p>
                      <p className="text-[11px] text-gray-500">HSD: {wv.exp}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(wv.code)}
                      className="px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      Chép
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── 4 Membership Tiers Display ── */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <Crown size={19} className="text-emerald-700" />
              Bảng Cấp Độ Hội Viên & Đặc Quyền
            </h2>
            <span className="text-xs text-gray-500">Cập nhật tự động sau mỗi đơn hoàn thành</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {tierList.map((t) => {
              const isCurrent = isLoggedIn && t.key === tierKey;
              return (
                <div
                  key={t.name}
                  className={cn(
                    "bg-white rounded-2xl p-5 border shadow-xs transition-all flex flex-col justify-between space-y-4 relative",
                    isCurrent
                      ? "border-amber-400 ring-2 ring-amber-400/20 shadow-md"
                      : "border-gray-200/90 hover:border-gray-300"
                  )}
                >
                  {isCurrent && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wider shadow-sm">
                      Hạng Của Bạn
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-bold text-base text-gray-900">Hạng {t.name}</h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {t.threshold === 0
                            ? "Mặc định khi đăng ký"
                            : `Từ ${t.threshold.toLocaleString("vi-VN")} đ`}
                        </p>
                      </div>
                      <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-bold border", t.badgeBg, t.badgeBorder, t.textColor)}>
                        {t.mult}
                      </span>
                    </div>

                    <div className="pt-3 border-t border-gray-100 space-y-2 text-xs">
                      {t.perks.map((perk, i) => (
                        <div key={i} className="flex items-start gap-2 text-gray-600">
                          <Check size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                          <span className="leading-snug">{perk}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-gray-100 text-center">
                    <span className="text-[11px] font-semibold text-gray-400">
                      {isCurrent ? "Đang áp dụng cho tài khoản" : "Cần đạt mức chi tiêu tương ứng"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Transaction History (Lịch sử giao dịch điểm thật) ── */}
        <div className="bg-white p-6 sm:p-7 rounded-3xl border border-gray-200/90 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <History size={18} className="text-emerald-700" />
              Lịch Sử Biến Động Điểm (Sao Kê Điểm AgriClub)
            </h2>
            <span className="text-xs text-gray-400">{transactions.length} giao dịch gần nhất</span>
          </div>

          {!isLoggedIn ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-xs text-gray-500">
                Vui lòng đăng nhập tài khoản để xem lịch sử cộng điểm và đổi quà AgriClub của bạn.
              </p>
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
              >
                <LogIn size={13} />
                <span>Đăng Nhập Ngay</span>
              </Link>
            </div>
          ) : transactions.length === 0 ? (
            <div className="text-center py-8 text-xs text-gray-400">
              Chưa có giao dịch biến động điểm nào. Đặt đơn hàng mới để bắt đầu tích lũy!
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {transactions.map((tx) => {
                const isPositive = tx.points > 0;
                return (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-900 flex items-center gap-2">
                        <span>{tx.description}</span>
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-bold",
                            tx.transactionType === "EARNED"
                              ? "bg-emerald-100 text-emerald-800"
                              : tx.transactionType === "BONUS"
                              ? "bg-amber-100 text-amber-800"
                              : tx.transactionType === "REVOKED"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-purple-100 text-purple-800"
                          )}
                        >
                          {tx.transactionType === "EARNED" ? "TÍCH ĐIỂM" : tx.transactionType === "BONUS" ? "THƯỞNG" : tx.transactionType === "REVOKED" ? "THU HỒI" : "ĐỔI QUÀ"}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-400 mt-0.5">
                        {tx.createdAt ? new Date(tx.createdAt).toLocaleString("vi-VN") : "Hôm nay"}
                      </div>
                    </div>
                    <div
                      className={cn(
                        "text-sm font-black whitespace-nowrap font-mono",
                        isPositive ? "text-emerald-600" : "text-purple-600"
                      )}
                    >
                      {isPositive ? `+${tx.points}` : `${tx.points}`} điểm
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── How it works ── */}
        <div className="bg-emerald-950 text-white rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="max-w-xl">
            <h3 className="text-base sm:text-lg font-bold">Cơ Chế Hoạt Động Của AgriClub</h3>
            <p className="text-xs text-emerald-200 mt-1">
              Mọi quy trình tính điểm và thăng hạng đều được quản lý tự động, minh bạch qua hệ thống cơ sở dữ liệu.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold">
                1
              </div>
              <h4 className="font-bold text-white text-sm">Mua Nông Sản Sạch</h4>
              <p className="text-emerald-200/80 leading-relaxed">
                Mỗi đơn hàng hoàn tất sẽ tự động tích lũy điểm dựa trên tổng tiền thanh toán và hệ số cấp bậc hội viên của bạn.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold">
                2
              </div>
              <h4 className="font-bold text-white text-sm">Tự Động Nâng Cấp</h4>
              <p className="text-emerald-200/80 leading-relaxed">
                Tổng chi tiêu được cập nhật liên tục để tự động thăng hạng Bạc, Vàng và Kim Cương mà không cần đăng ký thủ công.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold">
                3
              </div>
              <h4 className="font-bold text-white text-sm">Đổi Quà & Freeship Thật</h4>
              <p className="text-emerald-200/80 leading-relaxed">
                Dùng điểm tại quầy đổi thưởng để sinh mã voucher thật lưu vào database, dùng được ngay lúc thanh toán (checkout).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
