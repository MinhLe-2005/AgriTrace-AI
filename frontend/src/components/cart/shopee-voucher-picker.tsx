"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
  const [openModalCategory, setOpenModalCategory] = useState<VoucherCategory | null>(null);
  const [showUnavailableUsed, setShowUnavailableUsed] = useState(false);

  useEffect(() => {
    if (!openModalCategory) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenModalCategory(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openModalCategory]);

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

  const modalActiveRows = useMemo(
    () =>
      openModalCategory
        ? evaluatedList.filter(
            (ev) =>
              ev.category === openModalCategory &&
              ev.status !== "ALREADY_USED" &&
              ev.status !== "EXPIRED"
          )
        : [],
    [evaluatedList, openModalCategory]
  );

  const modalUsedOrExpiredRows = useMemo(
    () =>
      openModalCategory
        ? evaluatedList.filter(
            (ev) =>
              ev.category === openModalCategory &&
              (ev.status === "ALREADY_USED" || ev.status === "EXPIRED")
          )
        : [],
    [evaluatedList, openModalCategory]
  );

  const countsByCategory = useMemo(() => {
    const valid = evaluatedList.filter((e) => e.eligible);
    const activeAll = evaluatedList.filter(
      (e) => e.status !== "ALREADY_USED" && e.status !== "EXPIRED"
    );
    return {
      discountEligible: valid.filter((e) => e.category === "discount").length,
      freeshipEligible: valid.filter((e) => e.category === "freeship").length,
      discountTotal: activeAll.filter((e) => e.category === "discount").length,
      freeshipTotal: activeAll.filter((e) => e.category === "freeship").length,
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
            setOpenModalCategory(null);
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
                if (ev.eligible) {
                  onSelectVoucher(ev);
                  setOpenModalCategory(null);
                }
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

  const modalContent =
    openModalCategory && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
            onClick={() => setOpenModalCategory(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={
                openModalCategory === "freeship"
                  ? "Chọn Mã Freeship"
                  : "Chọn AgriTrace Voucher giảm giá"
              }
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      "flex size-9 items-center justify-center rounded-xl",
                      openModalCategory === "freeship"
                        ? "bg-teal-50 text-teal-700"
                        : "bg-orange-50 text-orange-600"
                    )}
                  >
                    {openModalCategory === "freeship" ? (
                      <Truck size={18} />
                    ) : (
                      <Ticket size={18} />
                    )}
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">
                      {openModalCategory === "freeship"
                        ? "Chọn Mã Vận Chuyển (Freeship)"
                        : "Chọn AgriTrace Voucher (Giảm Giá)"}
                    </h3>
                    <p className="text-[11px] text-gray-500">
                      {openModalCategory === "freeship"
                        ? "Áp dụng tối đa 1 mã Freeship cho phí giao xe lạnh"
                        : "Áp dụng tối đa 1 mã giảm giá cho tổng tiền nông sản"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Đóng hộp chọn mã"
                  onClick={() => setOpenModalCategory(null)}
                  className="rounded-xl p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Manual Input Inside Modal */}
              <div className="border-b border-gray-100 bg-gray-50/70 px-5 py-3 space-y-2">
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
                    placeholder={
                      openModalCategory === "freeship"
                        ? "Nhập mã Freeship (VD: FREESHIP, FREESHIP25)..."
                        : "Nhập mã giảm giá (VD: AGRI30, VIPGOLD)..."
                    }
                    className="flex-1 h-10 px-3.5 text-xs rounded-xl border border-gray-300 bg-white uppercase font-bold text-gray-900 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleSubmitCode()}
                    disabled={isApplyingCode || !codeInput.trim()}
                    className="px-4 h-10 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all disabled:opacity-50 shrink-0 flex items-center gap-1 cursor-pointer"
                  >
                    {isApplyingCode ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      "Áp dụng"
                    )}
                  </button>
                </div>
                {customError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0 text-rose-600" />
                    <span>{customError}</span>
                  </div>
                )}
              </div>

              {/* Scrollable Ticket List */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5 bg-gray-50/40">
                {modalActiveRows.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-white border border-gray-200 text-center text-xs text-gray-500">
                    Chưa có mã ưu đãi khả dụng trong nhóm này.
                  </div>
                ) : (
                  modalActiveRows.map((ev) => renderTicketCard(ev))
                )}

                {modalUsedOrExpiredRows.length > 0 && (
                  <div className="pt-2 border-t border-gray-200/80">
                    <button
                      type="button"
                      onClick={() => setShowUnavailableUsed((prev) => !prev)}
                      className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 flex items-center gap-1 cursor-pointer"
                    >
                      {showUnavailableUsed ? (
                        <ChevronUp size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      )}
                      <span>
                        Mã đã sử dụng / hết hạn ({modalUsedOrExpiredRows.length})
                      </span>
                    </button>
                    {showUnavailableUsed && (
                      <div className="mt-2 space-y-2">
                        {modalUsedOrExpiredRows.map((ev) =>
                          renderTicketCard(ev, true)
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between border-t border-gray-100 bg-white px-5 py-3">
                <span className="text-[11px] text-gray-500">
                  Bấm vào mã đủ điều kiện để áp dụng ngay cho đơn hàng
                </span>
                <button
                  type="button"
                  onClick={() => setOpenModalCategory(null)}
                  className="rounded-xl bg-gray-900 px-4 py-2 text-xs font-bold text-white hover:bg-gray-800 cursor-pointer"
                >
                  Xong
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
            <Tag size={14} className="text-orange-600" />
            <span>AgriTrace Voucher</span>
            <span className="text-[11px] font-normal text-gray-500">
              (Dùng riêng 1 Mã Freeship + 1 Mã giảm giá)
            </span>
          </div>
        </div>

        {/* Row 1: Dedicated Freeship Slot (Shopee Style) */}
        <div
          onClick={() => {
            setShowUnavailableUsed(false);
            setOpenModalCategory("freeship");
          }}
          className={cn(
            "flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-all cursor-pointer",
            selectedFreeshipCode
              ? "border-teal-300 bg-teal-50/70"
              : "border-gray-200 bg-gray-50/80 hover:border-teal-400 hover:bg-teal-50/30"
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-800">
              <Truck size={17} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-gray-900">
                  Mã Vận Chuyển (Freeship)
                </span>
                {selectedFreeshipCode ? (
                  <span className="rounded-md bg-teal-700 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {selectedFreeshipCode}
                  </span>
                ) : countsByCategory.freeshipEligible > 0 ? (
                  <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                    {countsByCategory.freeshipEligible} mã dùng được
                  </span>
                ) : (
                  <span className="rounded-full bg-gray-200/80 px-2 py-0.5 text-[10px] font-medium text-gray-600">
                    {countsByCategory.freeshipTotal} mã Freeship
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-gray-600 truncate">
                {selectedFreeshipCode
                  ? `Miễn phí vận chuyển (-${(selectedFreeshipEval?.estimatedDiscount ?? shippingFee).toLocaleString("vi-VN")}đ)`
                  : countsByCategory.freeshipEligible > 0
                  ? "Bấm để chọn mã miễn phí vận chuyển xe lạnh"
                  : "Xem điều kiện để áp dụng mã miễn phí vận chuyển"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {selectedFreeshipCode && (
              <button
                type="button"
                aria-label="Bỏ mã freeship"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveCategory("freeship");
                }}
                className="rounded-lg p-1 text-gray-400 hover:bg-white hover:text-rose-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-xs font-bold text-teal-800">
              {selectedFreeshipCode ? "Đổi mã" : "Chọn mã"}
              <ChevronRight size={14} />
            </span>
          </div>
        </div>

        {/* Row 2: Dedicated Order Discount Voucher Slot (Shopee Style) */}
        <div
          onClick={() => {
            setShowUnavailableUsed(false);
            setOpenModalCategory("discount");
          }}
          className={cn(
            "flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-all cursor-pointer",
            selectedDiscountCode
              ? "border-orange-300 bg-orange-50/70"
              : "border-gray-200 bg-gray-50/80 hover:border-orange-400 hover:bg-orange-50/30"
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
              <Ticket size={17} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-gray-900">
                  Voucher Giảm Giá Đơn Hàng
                </span>
                {selectedDiscountCode ? (
                  <span className="rounded-md bg-orange-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {selectedDiscountCode}
                  </span>
                ) : countsByCategory.discountEligible > 0 ? (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                    {countsByCategory.discountEligible} mã dùng được
                  </span>
                ) : (
                  <span className="rounded-full bg-gray-200/80 px-2 py-0.5 text-[10px] font-medium text-gray-600">
                    {countsByCategory.discountTotal} mã giảm giá
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-gray-600 truncate">
                {selectedDiscountCode
                  ? `Đang giảm ${selectedDiscountEval ? `-${selectedDiscountEval.estimatedDiscount.toLocaleString("vi-VN")}đ` : "trực tiếp"} cho đơn hàng`
                  : countsByCategory.discountEligible > 0
                  ? "Bấm để chọn mã giảm tiền nông sản"
                  : "Xem điều kiện hoặc nhập mã giảm giá"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {selectedDiscountCode && (
              <button
                type="button"
                aria-label="Bỏ mã giảm giá"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveCategory("discount");
                }}
                className="rounded-lg p-1 text-gray-400 hover:bg-white hover:text-rose-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-xs font-bold text-orange-700">
              {selectedDiscountCode ? "Đổi mã" : "Chọn mã"}
              <ChevronRight size={14} />
            </span>
          </div>
        </div>
      </div>

      {modalContent}
    </>
  );
}
