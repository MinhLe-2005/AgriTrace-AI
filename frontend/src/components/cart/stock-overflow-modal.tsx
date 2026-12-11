"use client";

import { AlertTriangle, Check, ShoppingBag, X } from "lucide-react";

export interface StockOverflowPrompt {
  productName: string;
  unit: string;
  requestedQty: number;
  availableQty: number;
  onBuyRemaining: () => void;
  onCancelSwitch: () => void;
}

/**
 * Hộp thoại hỏi khách hàng khi số lượng đặt mua vượt quá tồn kho khả dụng:
 * cho phép chọn mua toàn bộ số lượng còn lại hoặc hủy để đổi sang sản phẩm khác.
 */
export function StockOverflowModal({
  prompt,
  onClose,
}: {
  prompt: StockOverflowPrompt | null;
  onClose: () => void;
}) {
  if (!prompt) return null;

  const hasRemaining = prompt.availableQty > 0;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs cursor-pointer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-stone-200 overflow-hidden cursor-default animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="bg-amber-50 border-b border-amber-200 px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-amber-950">
                Số lượng vượt quá tồn kho
              </h3>
              <p className="text-[11px] text-amber-800">
                Kiểm tra tồn kho thực tế tại kho lạnh
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-amber-700 hover:text-amber-950 p-1 rounded-lg hover:bg-amber-100 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-stone-700 leading-relaxed">
          {hasRemaining ? (
            <p>
              Sản phẩm <strong className="text-stone-900">&ldquo;{prompt.productName}&rdquo;</strong> hiện chỉ còn{" "}
              <strong className="text-emerald-700 font-mono">
                {prompt.availableQty} {prompt.unit}
              </strong>{" "}
              trong kho (bạn đang chọn{" "}
              <strong className="text-rose-600 font-mono">
                {prompt.requestedQty} {prompt.unit}
              </strong>
              ). Bạn có muốn mua số lượng còn lại này không hay hủy để đổi sang sản phẩm khác?
            </p>
          ) : (
            <p>
              Sản phẩm <strong className="text-stone-900">&ldquo;{prompt.productName}&rdquo;</strong> hiện đã{" "}
              <strong className="text-rose-600">hết hàng</strong> trong kho. Vui lòng hủy để chọn sản phẩm khác.
            </p>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={prompt.onCancelSwitch}
              className="px-4 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShoppingBag size={14} />
              <span>Hủy &amp; đổi sản phẩm khác</span>
            </button>

            {hasRemaining && (
              <button
                type="button"
                onClick={prompt.onBuyRemaining}
                className="px-4 py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Check size={14} />
                <span>
                  Mua {prompt.availableQty} {prompt.unit} còn lại
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
