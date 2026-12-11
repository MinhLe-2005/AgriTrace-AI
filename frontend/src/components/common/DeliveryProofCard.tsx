"use client";

import { Camera, CheckCircle2, X, ZoomIn } from "lucide-react";
import { useState } from "react";

type DeliveryProofCardProps = {
  photoUrl?: string | null;
  title?: string;
  subtitle?: string;
  compact?: boolean;
};

export function DeliveryProofCard({
  photoUrl,
  title = "Ảnh xác nhận giao hàng tận nơi",
  subtitle = "Ảnh thực tế được tài xế / nhà vận chuyển chụp và nén gọn khi bàn giao",
  compact = false,
}: DeliveryProofCardProps) {
  const [open, setOpen] = useState(false);

  if (!photoUrl || !photoUrl.trim()) return null;

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-2 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-1.5 pr-2.5 text-left transition hover:bg-emerald-50"
          title="Nhấn để phóng to ảnh giao hàng"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt={title}
            className="h-11 w-11 rounded-lg border border-emerald-200 object-cover"
          />
          <div>
            <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-900">
              <Camera size={11} /> {title}
            </span>
            <span className="flex items-center gap-1 text-[10px] text-emerald-700">
              <ZoomIn size={10} /> Nhấn xem ảnh lớn
            </span>
          </div>
        </button>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                <CheckCircle2 size={14} className="shrink-0 text-emerald-700" />
                {title}
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-800/80">{subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="group relative h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-emerald-200 bg-white shadow-2xs"
              title="Nhấn để phóng to ảnh"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoUrl} alt={title} className="h-full w-full object-cover" />
              <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white opacity-0 transition group-hover:opacity-100">
                <ZoomIn size={16} />
              </span>
            </button>
          </div>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4"
        >
          <div
            className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl bg-white p-2.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <p className="text-xs font-bold text-gray-900">{title}</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full bg-gray-100 p-1.5 text-gray-600 hover:bg-gray-200"
                aria-label="Đóng ảnh"
              >
                <X size={15} />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoUrl}
              alt={title}
              className="max-h-[78vh] w-auto rounded-xl object-contain mx-auto"
            />
          </div>
        </div>
      )}
    </>
  );
}
