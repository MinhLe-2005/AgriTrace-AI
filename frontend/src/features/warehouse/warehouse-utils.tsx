"use client";

import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api";
import type { DocumentType } from "@/types/warehouse";

export const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  INBOUND: "Nhập kho",
  OUTBOUND: "Xuất kho",
  COUNT: "Kiểm kê",
  ADJUSTMENT: "Điều chỉnh",
  TRANSFER: "Chuyển kho",
  RETURN_IN: "Hoàn nhập",
  DISPOSAL: "Xuất hủy",
};

export const MOVEMENT_LABELS: Record<string, { label: string; cls: string }> = {
  INBOUND: {
    label: "Nhập kho",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-900",
  },
  OUTBOUND: {
    label: "Xuất kho",
    cls: "border-sky-200 bg-sky-50 text-sky-900",
  },
  TRANSFER_IN: {
    label: "Nhận chuyển kho",
    cls: "border-teal-200 bg-teal-50 text-teal-900",
  },
  TRANSFER_OUT: {
    label: "Xuất chuyển kho",
    cls: "border-indigo-200 bg-indigo-50 text-indigo-900",
  },
  COUNT: {
    label: "Kiểm kê",
    cls: "border-amber-200 bg-amber-50 text-amber-900",
  },
  ADJUSTMENT: {
    label: "Điều chỉnh",
    cls: "border-orange-200 bg-orange-50 text-orange-900",
  },
  RETURN_IN: {
    label: "Hoàn nhập KCS",
    cls: "border-amber-200 bg-amber-50 text-amber-950",
  },
  DISPOSAL: {
    label: "Xuất hủy",
    cls: "border-rose-200 bg-rose-50 text-rose-900",
  },
};

export const ALERT_TYPE_LABELS: Record<string, string> = {
  EXPIRY: "Hạn dùng",
  STALE: "Tồn lâu",
  QUALITY_HOLD: "Chất lượng",
  LEDGER_MISMATCH: "Lệch sổ cái",
  STALE_DRAFT: "Phiếu nháp treo",
  LOGISTICS_DISCREPANCY: "Lệch vận chuyển",
  SHORTAGE_ALERT: "Thiếu hàng nhập",
  STALE_RESERVATION: "Giữ hàng treo",
  LOW_STOCK: "Tồn thấp",
  SENSOR_OFFLINE: "Mất tín hiệu",
  TEMPERATURE_HIGH: "Nhiệt độ cao",
  TEMPERATURE_LOW: "Nhiệt độ thấp",
  HUMIDITY_HIGH: "Độ ẩm cao",
  HUMIDITY_LOW: "Độ ẩm thấp",
  NEAR_EXPIRY_HIGH_STOCK: "Gần hạn, tồn lớn",
  SHELF_LIFE_LOW_HIGH_STOCK: "Hạn ngắn, tồn lớn",
  SHELF_LIFE_DATA_MISSING: "Thiếu ngày thu hoạch",
};

export const STATUS_NAMES: Record<string, string> = {
  DRAFT: "Bản nháp",
  CONFIRMED: "Đã xác nhận",
  CANCELLED: "Đã hủy",
  HANDED_OVER: "Đã bàn giao",
  PARTIALLY_CONSUMED: "Đã xuất một phần",
  IN_TRANSIT: "Đang vận chuyển",
  RECEIVED: "Đã nhận đủ",
  ACTIVE: "Đang giữ",
  EXPIRED: "Hết hạn giữ",
  CONSUMED: "Đã xuất",
  RELEASED: "Đã giải phóng",
  OPEN: "Chưa xử lý",
  ACKNOWLEDGED: "Đang xử lý",
  RESOLVED: "Đã xử lý",
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  PENDING: "Chờ xử lý",
  PAID: "Đã thanh toán",
  CONFIRMED: "Đã xác nhận",
  PROCESSING: "Đang chuẩn bị",
  SHIPPING: "Đang giao hàng",
  DELIVERED: "Đã giao",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
  CANCELED: "Đã hủy",
  REFUNDED: "Đã hoàn tiền",
};

const STATUS_TONES: Record<string, string> = {
  DRAFT: "border-amber-200 bg-amber-50 text-amber-900",
  CONFIRMED: "border-emerald-200 bg-emerald-50 text-emerald-900",
  CANCELLED: "border-rose-200 bg-rose-50 text-rose-900",
  HANDED_OVER: "border-teal-200 bg-teal-50 text-teal-900",
  PARTIALLY_CONSUMED: "border-amber-200 bg-amber-50 text-amber-900",
  IN_TRANSIT: "border-sky-200 bg-sky-50 text-sky-900",
  RECEIVED: "border-emerald-300 bg-emerald-100 text-emerald-950",
  ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-900",
  EXPIRED: "border-rose-200 bg-rose-50 text-rose-900",
  CONSUMED: "border-teal-200 bg-teal-50 text-teal-900",
  RELEASED: "border-[#D8D1C4] bg-[#F4F1EA] text-[#576B60]",
  OPEN: "border-rose-200 bg-rose-50 text-rose-900",
  ACKNOWLEDGED: "border-amber-200 bg-amber-50 text-amber-900",
  RESOLVED: "border-emerald-200 bg-emerald-50 text-emerald-900",
};

export const roundKg = (value: number) => Math.round(value * 1000) / 1000;

export const quantity = (value?: number) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(
    value ?? 0
  );

export const quantitySummary = (value?: number) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(
    value ?? 0
  );

export const formatTime = (value?: string) =>
  value
    ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "—";

export const formatDateIso = (value: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);

function escapeCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: unknown[][]
) {
  if (typeof window === "undefined") return;
  const csvLines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function WarehouseErrorNotice({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  return error ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-sm text-rose-800 shadow-2xs"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
        <span>{getApiErrorMessage(error)}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 transition hover:bg-rose-100"
        >
          <RefreshCw size={12} />
          Thử lại
        </button>
      )}
    </div>
  ) : null;
}

export function WarehouseTable({
  head,
  empty,
  numericCols = [],
  sortKeys = [],
  sort,
  onSort,
  children,
}: {
  head: string[];
  empty?: boolean;
  numericCols?: number[];
  sortKeys?: (string | undefined)[];
  sort?: { key: string; dir: "asc" | "desc" };
  onSort?: (key: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
      <div className="max-h-[65vh] overflow-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
          <thead className="sticky top-0 z-10 border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] font-semibold uppercase tracking-wide text-[#576B60]">
            <tr>
              {head.map((h, idx) => {
                const sortKey = sortKeys[idx];
                const active = sortKey && sort?.key === sortKey;
                return (
                  <th
                    key={h}
                    className={
                      "px-3.5 py-2.5 font-semibold whitespace-nowrap" +
                      (numericCols.includes(idx) ? " text-right" : "")
                    }
                  >
                    {sortKey && onSort ? (
                      <button
                        type="button"
                        onClick={() => onSort(sortKey)}
                        className={
                          "inline-flex w-full items-center gap-1 transition-colors hover:text-[#166534] " +
                          (numericCols.includes(idx) ? "justify-end" : "justify-start")
                        }
                      >
                        <span>{h}</span>
                        <span className="text-[10px] text-[#8B978E]">
                          {active ? (sort.dir === "asc" ? "▲" : "▼") : "⇅"}
                        </span>
                      </button>
                    ) : (
                      h
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE4] text-[#16261E] [&_td]:px-3.5 [&_td]:py-2.5 [&_tr]:transition-colors [&_tr:hover]:bg-[#FBF9F5]">
            {empty ? (
              <tr>
                <td
                  colSpan={head.length}
                  className="py-8 text-center text-sm text-[#576B60]"
                >
                  Chưa có dữ liệu.
                </td>
              </tr>
            ) : (
              children
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function WarehouseStatusBadge({ value }: { value: string }) {
  return (
    <span
      className={
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap " +
        (STATUS_TONES[value] ?? "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]")
      }
    >
      {STATUS_NAMES[value] ?? value}
    </span>
  );
}
