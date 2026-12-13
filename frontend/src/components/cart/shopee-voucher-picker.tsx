"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Leaf,
  Loader2,
  Lock,
  Sparkles,
  Tag,
  Ticket,
  Truck,
  X,
} from "lucide-react";
import type { ApiVoucher } from "@/services/catalog.service";
import {
  evaluateVoucher,
  sortEvaluatedVouchers,
  type EvaluatedVoucher,
  type VoucherCategory,
  type VoucherOrderItemSnapshot,
} from "@/lib/voucher-rules";
import { cn } from "@/utils/cn";

export type ShopeeVoucherPickerProps = {
  vouchers: ApiVoucher[];
  subtotal: number;
  shippingFee: number;
  items: VoucherOrderItemSnapshot[];
  userTier?: string | null;
  firstOrderEligible: boolean;
  usedCodes: string[];
  selectedDiscountCode: string | null;
  selectedFreeshipCode: string | null;
  onSelectVoucher: (evaluated: EvaluatedVoucher) => void;
  onRemoveCategory: (category: VoucherCategory) => void;
  onApplyCustomCode: (code: string) => Promise<void> | void;
  isApplyingCode?: boolean;
  customError?: string | null;
};

export function ShopeeVoucherPicker({
  vouchers,
  subtotal,
  shippingFee,
  items,
  userTier,
  firstOrderEligible,
  usedCodes,
  selectedDiscountCode,
  selectedFreeshipCode,
  onSelectVoucher,
  onRemoveCategory,
  onApplyCustomCode,
  isApplyingCode = false,
  customError = null,
}: ShopeeVoucherPickerProps) {
  const [codeInput, setCodeInput] = useState("");
  const [activeTab, setActiveTab] = useState<"all" | "discount" | "freeship">("all");
  const [showAllRows, setShowAllRows] = useState(false);
  const [showUnavailableUsed, setShowUnavailableUsed] = useState(false);

  const evaluatedList = useMemo(() => {
    const ctx = {
      subtotal,
      shippingFee,
      items,
      userTier,
      firstOrderEligible,
      usedCodes,
    };
    return sortEvaluatedVouchers(vouchers.map((v) => evaluateVoucher(v, ctx)));
  }, [vouchers, subtotal, shippingFee, items, userTier, firstOrderEligible, usedCodes]);

  // Best eligible code per category ("Tốt nhất" badge like Shopee)
  const bestByCategory = useMemo(() => {
    const bestDiscount = evaluatedList.find((e) => e.category === "discount" && e.eligible);
    const bestFreeship = evaluatedList.find((e) => e.category === "freeship" && e.eligible);
    return {
      discount: bestDiscount?.code ?? null,
      freeship: bestFreeship?.code ?? null,
    };
  }, [evaluatedList]);

  const activeRows = useMemo(
    () =>
      evaluatedList.filter((ev) => {
        if (ev.status === "ALREADY_USED" || ev.status === "EXPIRED") return false;
        if (activeTab !== "all" && ev.category !== activeTab) return false;
        return true;
      }),
    [evaluatedList, activeTab]
  );

  const usedOrExpiredRows = useMemo(
    () =>
      evaluatedList.filter((ev) => {
        if (ev.status !== "ALREADY_USED" && ev.status !== "EXPIRED") return false;
        if (activeTab !== "all" && ev.category !== activeTab) return false;
        return true;
      }),
    [evaluatedList, activeTab]
  );

  const eligibleCounts = useMemo(() => {
    const valid = evaluatedList.filter((e) => e.eligible);
    return {
      all: valid.length,
      discount: valid.filter((e) => e.category === "discount").length,
      freeship: valid.filter((e) => e.category === "freeship").length,
    };
  }, [evaluatedList]);

  const selectedDiscountEval = useMemo(
    () =>
      selectedDiscountCode
        ? evaluatedList.find((e) => e.code === selectedDiscountCode.toUpperCase()) ?? null
        : null,
    [evaluatedList, selectedDiscountCode]
  );

  const selectedFreeshipEval = useMemo(
    () =>
      selectedFreeshipCode
        ? evaluatedList.find((e) => e.code === selectedFreeshipCode.toUpperCase()) ?? null
        : null,
    [evaluatedList, selectedFreeshipCode]
  );

  const visibleRows = showAllRows ? activeRows : activeRows.slice(0, 4);
  const hiddenCount = Math.max(0, activeRows.length - 4);

  async function handleSubmitCode(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return;
    await onApplyCustomCode(clean);
    setCodeInput("");
  }

  function renderTicketCard(ev: EvaluatedVoucher, isArchived = false) {
    const isSelected =
      (ev.category === "discount" && selectedDiscountCode?.toUpperCase() === ev.code) ||
      (ev.category === "freeship" && selectedFreeshipCode?.toUpperCase() === ev.code);

    const isBest =
      ev.eligible &&
      ((ev.category === "discount" && bestByCategory.discount === ev.code) ||
        (ev.category === "freeship" && bestByCategory.freeship === ev.code));

    const stubTheme = !ev.eligible
      ? "from-gray-400 to-gray-500"
      : ev.category === "freeship"
      ? "from-emerald-600 to-teal-700"
      : ev.minTier !== "BRONZE"
      ? "from-amber-600 to-yellow-700"
      : "from-orange-500 to-rose-600";

    return (
      <div
        key={ev.code}
        onClick={() => {
          if (ev.eligible && !isApplyingCode) {
            onSelectVoucher(ev);
          }
        }}
        className={cn(
          "rounded-2xl border overflow-hidden transition-all flex items-stretch bg-white",
          ev.eligible
            ? isSelected
              ? "border-emerald-600 ring-2 ring-emerald-500/20 shadow-xs cursor-pointer"
              : "border-gray-200 hover:border-emerald-500 hover:shadow-xs cursor-pointer"
            : "border-gray-200 bg-gray-50/70 opacity-85 cursor-not-allowed",
          isArchived && "opacity-65"
        )}
      >
        {/* Left Shopee Ticket Stub */}
        <div
          className={cn(
            "w-16 sm:w-20 shrink-0 bg-gradient-to-br text-white px-1.5 py-2 flex flex-col items-center justify-center text-center relative select-none",
            stubTheme
          )}
        >
          {ev.category === "freeship" ? (
            <Truck size={14} className="mb-0.5 opacity-95" />
          ) : ev.minTier !== "BRONZE" ? (
            <Crown size={14} className="mb-0.5 opacity-95" />
          ) : (
            <Ticket size={14} className="mb-0.5 opacity-95" />
          )}
          <span className="text-xs sm:text-sm font-black leading-tight tracking-tight">
            {ev.stubValue}
          </span>
          <span className="text-[9px] sm:text-[10px] font-medium opacity-90 leading-tight mt-0.5">
            {ev.stubSubLabel}
          </span>
          <div className="hidden sm:block absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border border-gray-200" />
        </div>

        {/* Dashed perforation */}
        <div className="border-r border-dashed border-gray-200 my-1.5" />

        {/* Right Details + Explicit Conditions Below */}
        <div className="flex-1 min-w-0 p-2.5 sm:p-3 flex flex-col justify-between gap-1.5">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono font-extrabold text-xs text-gray-900">
                  {ev.code}
                </span>
                {isBest && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold inline-flex items-center gap-0.5">
                    <Sparkles size={10} />
                    Tốt nhất
                  </span>
                )}
                {ev.minTier !== "BRONZE" && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                    Từ {ev.minTier}
                  </span>
                )}
                {ev.firstOrderOnly && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                    Đơn đầu
                  </span>
                )}
                {ev.applicableCert && (
                  <span className="px-1.5 py-0.5 rounded bg-lime-100 text-lime-800 text-[10px] font-bold inline-flex items-center gap-0.5">
                    <Leaf size={10} />
                    {ev.applicableCert}
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-gray-800 mt-0.5 line-clamp-1">
                {ev.voucher.title}
              </p>
            </div>

            {/* Selection Control */}
            <button
              type="button"
              disabled={!ev.eligible || isApplyingCode}
              onClick={(e) => {
                e.stopPropagation();
                if (ev.eligible) onSelectVoucher(ev);
              }}
              className={cn(
                "shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1",
                !ev.eligible
                  ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                  : isSelected
                  ? "bg-emerald-700 text-white shadow-2xs cursor-pointer"
                  : "bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 cursor-pointer"
              )}
            >
              {!ev.eligible ? (
                <>
                  <Lock size={11} />
                  <span>Chưa đạt</span>
                </>
              ) : isSelected ? (
                <>
                  <Check size={12} />
                  <span>Đang chọn</span>
                </>
              ) : (
                <span>Chọn</span>
              )}
            </button>
          </div>

          {/* Condition Line Directly Underneath (Always Visible!) */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-600">
            <span className="font-medium text-gray-800">
              {ev.minOrder > 0
                ? `Đơn tối thiểu ${ev.minOrder.toLocaleString("vi-VN")}đ`
                : "Đơn từ 0đ"}
            </span>
            {ev.maxDiscount && (
              <>
                <span className="text-gray-300">•</span>
                <span>Tối đa {ev.maxDiscount.toLocaleString("vi-VN")}đ</span>
              </>
            )}
            <span className="text-gray-300">•</span>
            <span className="inline-flex items-center gap-0.5 text-gray-500">
              <Clock size={10} />
              HSD {ev.expDisplay}
            </span>
            <span className="text-gray-300">•</span>
            <span className="text-gray-500">1 lượt/TK</span>
          </div>

          {/* Bottom Eligibility / Reason / Savings Bar */}
          {ev.eligible ? (
            <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
              <CheckCircle2 size={12} className="shrink-0" />
              <span>
                {ev.category === "freeship"
                  ? `Giảm ngay ${ev.estimatedDiscount.toLocaleString("vi-VN")}đ phí giao xe lạnh`
                  : `Tiết kiệm ngay ${ev.estimatedDiscount.toLocaleString("vi-VN")}đ cho đơn này`}
              </span>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-amber-800 flex items-center gap-1">
                <AlertCircle size={12} className="shrink-0 text-amber-600" />
                <span>{ev.reasonText}</span>
              </div>
              {ev.status === "NEEDS_MORE_SPEND" && ev.minOrder > 0 && (
                <div className="h-1 w-full rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all"
                    style={{ width: `${Math.max(6, ev.progressPct)}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-3.5 sm:p-4 rounded-2xl bg-gray-50/90 border border-gray-200">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
          <Tag size={14} className="text-orange-600" />
          <span>AgriTrace Voucher</span>
          <span className="text-[11px] font-normal text-gray-500">
            (Chọn tối đa 1 Mã giảm giá + 1 Mã Freeship)
          </span>
        </div>
        {eligibleCounts.all > 0 && (
          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            {eligibleCounts.all} mã dùng được ngay
          </span>
        )}
      </div>

      {/* Selected Slot Pills (Shopee Dual Slot Summary) */}
      {(selectedDiscountCode || selectedFreeshipCode) && (
        <div className="flex flex-wrap gap-2">
          {selectedDiscountCode && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-900">
              <CheckCircle2 size={14} className="text-emerald-700 shrink-0" />
              <span>
                Giảm giá <strong>{selectedDiscountCode}</strong>
                {selectedDiscountEval
                  ? ` (-${selectedDiscountEval.estimatedDiscount.toLocaleString("vi-VN")}đ)`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => onRemoveCategory("discount")}
                className="text-gray-500 hover:text-rose-600 cursor-pointer"
                title="Bỏ mã giảm giá"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {selectedFreeshipCode && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-300 text-xs text-teal-900">
              <Truck size={14} className="text-teal-700 shrink-0" />
              <span>
                Freeship <strong>{selectedFreeshipCode}</strong>
                {selectedFreeshipEval
                  ? ` (-${selectedFreeshipEval.estimatedDiscount.toLocaleString("vi-VN")}đ)`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => onRemoveCategory("freeship")}
                className="text-gray-500 hover:text-rose-600 cursor-pointer"
                title="Bỏ mã freeship"
              >
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Manual Voucher Code Input (avoid nested <form> compatibility — Enter handled cleanly) */}
      <div className="flex gap-2">
        <input
          type="text"
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSubmitCode();
            }
          }}
          placeholder="Nhập mã ưu đãi (VD: AGRI30, FREESHIP, VIPGOLD)..."
          className="flex-1 h-9 px-3 text-xs rounded-xl border border-gray-300 bg-white uppercase font-bold text-gray-900 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500 outline-none"
        />
        <button
          type="button"
          onClick={() => handleSubmitCode()}
          disabled={isApplyingCode || !codeInput.trim()}
          className="px-4 h-9 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all disabled:opacity-50 shrink-0 flex items-center gap-1 cursor-pointer"
        >
          {isApplyingCode ? <Loader2 size={13} className="animate-spin" /> : "Áp dụng"}
        </button>
      </div>

      {customError && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0 text-rose-600" />
          <span>{customError}</span>
        </div>
      )}

      {/* Shopee Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {(
          [
            { key: "all", label: `Tất cả (${evaluatedList.filter((e) => e.status !== "ALREADY_USED" && e.status !== "EXPIRED").length})` },
            { key: "discount", label: `Giảm giá (${evaluatedList.filter((e) => e.category === "discount" && e.status !== "ALREADY_USED" && e.status !== "EXPIRED").length})` },
            { key: "freeship", label: `Freeship (${evaluatedList.filter((e) => e.category === "freeship" && e.status !== "ALREADY_USED" && e.status !== "EXPIRED").length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "px-2.5 py-1 rounded-lg font-semibold transition-all whitespace-nowrap cursor-pointer",
              activeTab === tab.key
                ? "bg-gray-900 text-white"
                : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-100"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Voucher Ticket Cards */}
      {visibleRows.length === 0 ? (
        <div className="p-4 rounded-xl bg-white border border-gray-200 text-center text-xs text-gray-500">
          Chưa có mã ưu đãi khả dụng trong nhóm này.
        </div>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
          {visibleRows.map((ev) => renderTicketCard(ev))}
        </div>
      )}

      {/* Expand / Collapse More Active Vouchers */}
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowAllRows((prev) => !prev)}
          className="w-full py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-[11px] font-semibold text-gray-700 flex items-center justify-center gap-1 cursor-pointer transition-colors"
        >
          {showAllRows ? (
            <>
              <ChevronUp size={13} />
              <span>Thu gọn bớt</span>
            </>
          ) : (
            <>
              <ChevronDown size={13} />
              <span>Xem thêm {hiddenCount} mã ưu đãi khác (kèm điều kiện)</span>
            </>
          )}
        </button>
      )}

      {/* Collapsible Used / Expired Section */}
      {usedOrExpiredRows.length > 0 && (
        <div className="pt-1 border-t border-gray-200/80">
          <button
            type="button"
            onClick={() => setShowUnavailableUsed((prev) => !prev)}
            className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 flex items-center gap-1 cursor-pointer"
          >
            {showUnavailableUsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>Mã đã sử dụng / hết hạn ({usedOrExpiredRows.length})</span>
          </button>
          {showUnavailableUsed && (
            <div className="mt-2 space-y-2 max-h-48 overflow-y-auto pr-0.5">
              {usedOrExpiredRows.map((ev) => renderTicketCard(ev, true))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
