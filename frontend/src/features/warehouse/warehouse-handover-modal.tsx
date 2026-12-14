"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Printer,
  Thermometer,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { toast } from "@/stores/toast-store";
import { quantity } from "./warehouse-utils";

export interface HandoverShipmentOption {
  shipmentCode: string;
  driverName?: string | null;
  vehicleNumber?: string | null;
  destination?: string | null;
  temperatureC?: number | null;
  status?: string | null;
  orderCodes?: string | null;
}

export interface HandoverTarget {
  mode: "RESERVATION" | "DOCUMENT";
  orderCode: string;
  reservationId?: string;
  documentId?: string;
  productSummary?: string | null;
  totalKg?: number | null;
  defaultShipmentCode?: string | null;
  isPartial?: boolean;
  suggestedWarehouses?: string | null;
}

interface Props {
  target: HandoverTarget;
  warehouseName: string;
  shipmentOptions: HandoverShipmentOption[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    reference: string;
    shipmentCode?: string;
    note: string;
  }) => Promise<boolean>;
  onCreateTransfer?: () => void;
}

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printHandoverReceipt(data: {
  reference: string;
  orderCode: string;
  warehouseName: string;
  productSummary: string;
  totalKg?: number | null;
  shipment?: HandoverShipmentOption;
  shipmentCode?: string;
  tempC?: string;
  note?: string;
}) {
  if (typeof window === "undefined") return;
  const popup = window.open("", "_blank", "width=760,height=820");
  if (!popup) {
    toast.error("Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép popup để in biên bản.");
    return;
  }
  const shipText = data.shipment
    ? `${data.shipment.shipmentCode} · ${data.shipment.driverName || "Tài xế"} · ${data.shipment.vehicleNumber || "—"}`
    : data.shipmentCode || "Chưa gán chuyến (tự giao / chờ điều xe)";

  popup.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Biên bản bàn giao - ${escapeHtml(data.reference)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #16261e; margin: 28px; font-size: 13px; }
    h1 { font-size: 18px; margin: 0 0 4px; text-transform: uppercase; }
    .meta { color: #576b60; font-size: 12px; margin-bottom: 18px; }
    .box { border: 1px solid #d8d1c4; border-radius: 8px; padding: 14px; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .label { font-size: 10px; text-transform: uppercase; color: #576b60; font-weight: 700; margin-bottom: 2px; }
    .val { font-weight: 600; color: #16261e; }
    .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 40px; text-align: center; }
    .sign div { padding-top: 56px; border-top: 1px dashed #9ca3af; font-size: 12px; }
  </style>
</head>
<body>
  <h1>BIÊN BẢN XUẤT KHO &amp; BÀN GIAO VẬN CHUYỂN</h1>
  <div class="meta">Số biên bản: <strong>${escapeHtml(data.reference)}</strong> · Thời gian: ${escapeHtml(new Date().toLocaleString("vi-VN"))}</div>
  <div class="box grid">
    <div>
      <div class="label">Kho xuất hàng</div>
      <div class="val">${escapeHtml(data.warehouseName)}</div>
    </div>
    <div>
      <div class="label">Mã đơn hàng</div>
      <div class="val">#${escapeHtml(data.orderCode)}</div>
    </div>
    <div>
      <div class="label">Chuyến xe lạnh &amp; Tài xế</div>
      <div class="val">${escapeHtml(shipText)}</div>
    </div>
    <div>
      <div class="label">Nhiệt độ kiểm tra lúc bàn giao</div>
      <div class="val">${escapeHtml(data.tempC ? `${data.tempC} °C` : "Đạt chuẩn chuỗi lạnh")}</div>
    </div>
  </div>
  <div class="box">
    <div class="label">Hàng hóa bàn giao</div>
    <div class="val" style="margin-top:4px">${escapeHtml(data.productSummary || "Theo phiếu xuất kho")}</div>
    ${data.totalKg != null && data.totalKg > 0 ? `<div style="margin-top:6px">Tổng khối lượng xuất: <strong>${escapeHtml(quantity(data.totalKg))} kg</strong></div>` : ""}
    ${data.note ? `<div style="margin-top:6px;color:#576b60">Ghi chú: ${escapeHtml(data.note)}</div>` : ""}
  </div>
  <div class="sign">
    <div>Đại diện Thủ kho xuất (Ký, ghi rõ họ tên)</div>
    <div>Tài xế / Bên vận chuyển nhận hàng (Ký, ghi rõ họ tên)</div>
  </div>
</body>
</html>`);
  popup.document.close();
  popup.focus();
  popup.print();
}

export function WarehouseHandoverModal({
  target,
  warehouseName,
  shipmentOptions,
  busy,
  onClose,
  onConfirm,
  onCreateTransfer,
}: Props) {
  const defaultRef = `BB-${target.orderCode}`;
  const [reference, setReference] = useState(defaultRef);
  const matchingShipments = useMemo(() => {
    const codeUpper = target.orderCode.trim().toUpperCase();
    return shipmentOptions.filter((s) => {
      if (
        target.defaultShipmentCode &&
        s.shipmentCode.trim().toUpperCase() === target.defaultShipmentCode.trim().toUpperCase()
      ) {
        return true;
      }
      if (!s.orderCodes) return false;
      return s.orderCodes
        .split(/[,;\s]+/)
        .map((c) => c.replace(/^#/, "").trim().toUpperCase())
        .includes(codeUpper);
    });
  }, [shipmentOptions, target.orderCode, target.defaultShipmentCode]);

  const [shipmentCode, setShipmentCode] = useState(
    target.defaultShipmentCode ?? matchingShipments[0]?.shipmentCode ?? ""
  );
  const [handoverTempC, setHandoverTempC] = useState("4.0");
  const [note, setNote] = useState("");
  const [completed, setCompleted] = useState(false);

  const selectedShipment = useMemo(
    () => matchingShipments.find((s) => s.shipmentCode === shipmentCode),
    [matchingShipments, shipmentCode]
  );

  const canSubmit = !busy && !!reference.trim();

  async function handleSubmit() {
    if (!canSubmit) return;
    const finalNote = [
      note.trim(),
      handoverTempC.trim() ? `Nhiệt độ bàn giao: ${handoverTempC.trim()}°C` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const ok = await onConfirm({
      reference: reference.trim() || defaultRef,
      shipmentCode: shipmentCode.trim() || undefined,
      note: finalNote || `Xuất & bàn giao đơn #${target.orderCode}`,
    });
    if (ok) {
      setCompleted(true);
    }
  }

  return (
    <Modal
      title={
        completed
          ? `Đã bàn giao đơn #${target.orderCode}`
          : `Xuất & Bàn giao · #${target.orderCode}`
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {completed ? (
        <div className="space-y-4 text-xs">
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-[#166534]">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="text-sm font-bold">
                Đã xuất kho và xác nhận bàn giao thành công!
              </p>
              <p className="text-[#16261E]">
                Biên bản <strong className="font-mono">{reference}</strong>
                {shipmentCode ? (
                  <>
                    {" "}
                    · Chuyến <strong className="font-mono">{shipmentCode}</strong>
                  </>
                ) : (
                  " · Chờ Vận chuyển gán xe"
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="gap-1.5"
              onClick={() =>
                printHandoverReceipt({
                  reference,
                  orderCode: target.orderCode,
                  warehouseName,
                  productSummary: target.productSummary || "Theo phiếu xuất kho",
                  totalKg: target.totalKg,
                  shipment: selectedShipment,
                  shipmentCode: shipmentCode.trim() || undefined,
                  tempC: handoverTempC.trim(),
                  note: note.trim(),
                })
              }
            >
              <Printer size={14} />
              In biên bản bàn giao
            </Button>
            <Button size="sm" onClick={onClose}>
              Hoàn tất
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5 text-xs">
          {/* Summary */}
          <div className="rounded-2xl border border-[#E4DFD5] bg-[#FBF9F5] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-sm font-bold text-[#16261E]">
                #{target.orderCode}
              </span>
              {target.totalKg != null && target.totalKg > 0 && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#166534]">
                  {quantity(target.totalKg)} kg
                </span>
              )}
            </div>
            {target.productSummary && (
              <p className="mt-1 text-[11px] text-[#576B60]">{target.productSummary}</p>
            )}
          </div>

          {/* Partial fulfillment warning */}
          {target.isPartial && (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/85 p-3 text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-700" />
                <div>
                  <p className="font-bold">Cảnh báo xuất một phần đơn hàng</p>
                  <p className="mt-0.5 text-[11px] text-amber-900">
                    Kho này chỉ đáp ứng một phần các món của đơn.
                    {target.suggestedWarehouses
                      ? ` Kho có phần còn lại: ${target.suggestedWarehouses}.`
                      : ""}{" "}
                    Bạn có thể xuất tách đợt hoặc tạo phiếu chuyển kho gom hàng về 1 đầu xuất.
                  </p>
                </div>
              </div>
              {onCreateTransfer && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 gap-1 border-amber-300 bg-white px-2.5 text-[11px] text-amber-950 hover:bg-amber-100"
                  onClick={() => {
                    onClose();
                    onCreateTransfer();
                  }}
                >
                  <ArrowRightLeft size={12} />
                  Tạo phiếu chuyển kho gom hàng
                </Button>
              )}
            </div>
          )}

          {/* Cold-chain shipment selector (only shipments actually linked to this order) */}
          <div className="space-y-1.5">
            <label className="block font-semibold text-[#16261E]">
              Chuyến xe lạnh nhận hàng
            </label>
            {matchingShipments.length > 0 ? (
              <>
                <Select
                  value={shipmentCode}
                  onChange={(e) => setShipmentCode(e.target.value)}
                  className="h-9 text-xs"
                >
                  <option value="">— Chưa gán chuyến cụ thể (bàn giao trực tiếp) —</option>
                  {matchingShipments.map((s) => (
                    <option key={s.shipmentCode} value={s.shipmentCode}>
                      {s.shipmentCode}
                      {s.vehicleNumber ? ` · ${s.vehicleNumber}` : ""}
                      {s.driverName ? ` · ${s.driverName}` : ""}
                      {s.temperatureC != null ? ` (${s.temperatureC}°C)` : ""}
                    </option>
                  ))}
                </Select>
                {selectedShipment && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-950">
                    <Truck size={13} className="text-sky-700" />
                    <span className="font-semibold">
                      {selectedShipment.driverName || "Tài xế"}
                    </span>
                    {selectedShipment.vehicleNumber && (
                      <span className="font-mono">{selectedShipment.vehicleNumber}</span>
                    )}
                    {selectedShipment.temperatureC != null && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-white px-2 py-0.5 font-mono font-bold text-sky-800">
                        <Thermometer size={10} />
                        {selectedShipment.temperatureC}°C
                      </span>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 text-[11px] text-sky-950">
                Đơn <strong className="font-mono">#{target.orderCode}</strong> hiện{" "}
                <strong>chưa được bên Vận chuyển gán chuyến xe lạnh</strong>. Bạn vẫn có thể bấm{" "}
                <strong>Xác nhận Xuất &amp; Bàn giao</strong> ngay (kho ghi nhận xuất hàng sẵn sàng cho bên Vận chuyển tới lấy).
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-semibold text-[#16261E]">
                Mã biên bản bàn giao <span className="text-rose-600">*</span>
              </span>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="h-9 font-mono text-xs"
                placeholder={defaultRef}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-[#16261E]">
                Nhiệt độ bàn giao (°C)
              </span>
              <Input
                type="number"
                step="0.1"
                value={handoverTempC}
                onChange={(e) => setHandoverTempC(e.target.value)}
                className="h-9 font-mono text-xs"
                placeholder="4.0"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-[#16261E]">
              Ghi chú bàn giao (tùy chọn)
            </span>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="h-9 text-xs"
              placeholder="VD: Đã đóng 4 thùng xốp + đá gel, niêm phong nguyên vẹn…"
            />
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#EFECE4] pt-3">
            <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
              Hủy
            </Button>
            <Button
              size="sm"
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
            >
              {busy ? "Đang bàn giao…" : "Xác nhận Xuất & Bàn giao"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
