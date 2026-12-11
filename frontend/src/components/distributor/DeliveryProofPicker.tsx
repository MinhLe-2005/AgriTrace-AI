"use client";

import { Camera, CheckCircle2, ImagePlus, Trash2, ZoomIn, X } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { compressAvatarImage, formatBytes } from "@/utils/image-compress";
import { toast } from "@/stores/toast-store";

type DeliveryProofPickerProps = {
  value?: string;
  onChange: (photoDataUrl?: string) => void;
  label?: string;
  helperText?: string;
  accent?: "amber" | "emerald";
  disabled?: boolean;
};

const TARGET_DATA_URL_CHARS = 70_000;
const MAX_DATA_URL_CHARS = 110_000;
const COMPRESSION_PRESETS = [
  { maxEdge: 480, quality: 0.55 },
  { maxEdge: 380, quality: 0.45 },
  { maxEdge: 300, quality: 0.35 },
] as const;

export function DeliveryProofPicker({
  value,
  onChange,
  label = "Ảnh xác nhận giao hàng (tùy chọn · tự nén nhỏ)",
  helperText = "Chụp hoặc tải ảnh gói hàng tại điểm giao. Hệ thống tự nén siêu nhẹ (~15–50 KB WebP, ≤ 480px) để không nặng DB.",
  accent = "amber",
  disabled = false,
}: DeliveryProofPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [statsText, setStatsText] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setCompressing(true);
    try {
      let result = await compressAvatarImage(
        file,
        COMPRESSION_PRESETS[0].maxEdge,
        COMPRESSION_PRESETS[0].maxEdge,
        COMPRESSION_PRESETS[0].quality
      );
      for (const preset of COMPRESSION_PRESETS.slice(1)) {
        if (result.dataUrl.length <= TARGET_DATA_URL_CHARS) break;
        result = await compressAvatarImage(file, preset.maxEdge, preset.maxEdge, preset.quality);
      }
      if (result.dataUrl.length > MAX_DATA_URL_CHARS) {
        toast.error("Ảnh vẫn quá lớn sau khi nén (< 80 KB). Vui lòng chọn ảnh nhẹ hơn.");
        return;
      }
      onChange(result.dataUrl);
      setStatsText(
        `Đã nén còn ${formatBytes(result.compressedSize)} (giảm ${result.savedPercent}% · ${result.width}×${result.height}px)`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể xử lý ảnh.");
    } finally {
      setCompressing(false);
    }
  }

  function clearPhoto() {
    onChange(undefined);
    setStatsText(null);
  }

  const borderTheme =
    accent === "emerald"
      ? "border-emerald-200 bg-emerald-50/40 hover:border-emerald-300"
      : "border-amber-200 bg-amber-50/40 hover:border-amber-300";
  const btnTheme =
    accent === "emerald"
      ? "bg-emerald-600 hover:bg-emerald-700 text-white"
      : "bg-amber-600 hover:bg-amber-700 text-white";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-gray-700 flex items-center gap-1.5">
          <Camera size={13} className={accent === "emerald" ? "text-emerald-700" : "text-amber-700"} />
          {label}
        </span>
        {value && (
          <button
            type="button"
            disabled={disabled}
            onClick={clearPhoto}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-50"
          >
            <Trash2 size={12} /> Xóa ảnh
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        disabled={disabled || compressing}
        className="hidden"
      />

      {!value ? (
        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => inputRef.current?.click()}
          className={`flex w-full items-center justify-between gap-3 rounded-xl border border-dashed px-3 py-2.5 text-left transition disabled:opacity-60 ${borderTheme}`}
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gray-800">
              {compressing ? "Đang nén ảnh nhỏ gọn..." : "Chụp / chọn ảnh giao hàng"}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-gray-500">{helperText}</p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${btnTheme}`}>
            <ImagePlus size={13} /> Chọn ảnh
          </span>
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-2.5">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-100"
            title="Nhấn để phóng to ảnh"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt="Ảnh xác nhận giao hàng" className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition group-hover:opacity-100 text-white">
              <ZoomIn size={16} />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-xs font-bold text-emerald-700">
              <CheckCircle2 size={13} /> Đã đính kèm ảnh giao hàng
            </p>
            {statsText && <p className="mt-0.5 text-[11px] text-gray-500">{statsText}</p>}
            <button
              type="button"
              disabled={disabled || compressing}
              onClick={() => inputRef.current?.click()}
              className="mt-1.5 text-[11px] font-bold text-amber-700 hover:underline disabled:opacity-50"
            >
              Đổi ảnh khác
            </button>
          </div>
        </div>
      )}

      {previewOpen && value && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem trước ảnh xác nhận giao hàng"
          onClick={() => setPreviewOpen(false)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4"
        >
          <div className="relative max-h-[85vh] max-w-xl overflow-hidden rounded-2xl bg-white p-2 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="absolute right-3 top-3 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              aria-label="Đóng"
            >
              <X size={16} />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt="Ảnh xác nhận giao hàng phóng to" className="max-h-[80vh] w-auto rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
