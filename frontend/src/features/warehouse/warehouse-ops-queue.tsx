"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileClock,
  MessageCircle,
  MessageSquareWarning,
  PackageCheck,
  RotateCcw,
  Thermometer,
  Trash2,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resolveBackendUrl } from "@/lib/api";
import {
  DOC_TYPE_LABELS,
  formatTime,
  quantity,
  roundKg,
} from "./warehouse-utils";
import type {
  DefectReport,
  DocumentType,
  LotSummary,
  PickupShipment,
  Reservation,
  RiskAlert,
  WarehouseDocument,
} from "@/types/warehouse";

interface Props {
  warehouseId: string;
  warehouseName?: string;
  warehouseActive?: boolean;
  canOperate?: boolean;
  documents: WarehouseDocument[];
  reservations: Reservation[];
  alerts: RiskAlert[];
  incomingLots?: LotSummary[];
  defectReports?: DefectReport[];
  pickupShipments?: PickupShipment[];
  warehouseNamesById?: Map<string, string>;
  onCreateDocument: (type: DocumentType) => void;
  onReceiveLot?: (lotId: string) => void;
  onResolveDefectReport?: (lotCode: string, note: string) => Promise<boolean>;
  onReceiveTransfer: (doc: WarehouseDocument) => void;
  onOpenDocument: (doc: WarehouseDocument) => void;
  onJumpOrders: () => void;
  onJumpAlerts: () => void;
  onJumpDrafts: () => void;
}

export function WarehouseOpsQueue({
  warehouseId,
  warehouseName,
  warehouseActive = true,
  canOperate = true,
  documents,
  reservations,
  alerts,
  incomingLots = [],
  defectReports = [],
  pickupShipments = [],
  warehouseNamesById,
  onCreateDocument,
  onReceiveLot,
  onResolveDefectReport,
  onReceiveTransfer,
  onOpenDocument,
  onJumpOrders,
  onJumpAlerts,
  onJumpDrafts,
}: Props) {
  const [resolvingCode, setResolvingCode] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [submittingResolve, setSubmittingResolve] = useState(false);
  const incomingTransfers = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.type === "TRANSFER" &&
          d.status === "IN_TRANSIT" &&
          d.targetWarehouseId === warehouseId &&
          d.warehouseId !== warehouseId
      ),
    [documents, warehouseId]
  );

  const pendingDrafts = useMemo(
    () =>
      documents.filter(
        (d) => d.status === "DRAFT" && d.warehouseId === warehouseId
      ),
    [documents, warehouseId]
  );

  const activeReservations = useMemo(
    () =>
      reservations.filter(
        (r) => r.status === "ACTIVE" || r.status === "PARTIALLY_CONSUMED"
      ),
    [reservations]
  );

  const openAlerts = useMemo(
    () => alerts.filter((a) => a.status !== "RESOLVED"),
    [alerts]
  );

  const criticalAlerts = useMemo(
    () => openAlerts.filter((a) => a.severity === "CRITICAL"),
    [openAlerts]
  );

  return (
    <section className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] pb-3">
        <div>
          <h2 className="text-sm font-bold text-[#16261E]">
            Hàng đợi vận hành hôm nay
          </h2>
          <p className="text-xs text-[#576B60]">
            Tổng hợp các việc cần xử lý ngay tại kho: đơn chờ bàn giao, xe chuyển kho sắp đến, phiếu nháp &amp; sự cố lạnh.
          </p>
        </div>
        {canOperate && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={!warehouseActive}
              className="h-8 text-xs"
              onClick={() => onCreateDocument("RETURN_IN")}
            >
              <RotateCcw size={13} />
              Hoàn nhập KCS
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="h-8 border-rose-200 text-xs text-rose-800 hover:bg-rose-50"
              onClick={() => onCreateDocument("DISPOSAL")}
            >
              <Trash2 size={13} />
              Xuất hủy hỏng/hết hạn
            </Button>
          </div>
        )}
      </div>

      {incomingLots.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
              <PackageCheck size={15} className="text-emerald-700" />
              <span>
                Lô nông trại chờ tiếp nhận tại{" "}
                <strong>{warehouseName || "kho này"}</strong> (
                {incomingLots.length} lô)
              </span>
            </div>
            <span className="text-[11px] text-emerald-800">
              Chỉ hiển thị lô gửi đích danh về kho này hoặc lô chưa gán kho
            </span>
          </div>
          <div className="mt-2.5 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {incomingLots.slice(0, 6).map((lot) => {
              const routedHere = lot.targetWarehouseId === warehouseId;
              return (
                <div
                  key={lot.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold text-[#16261E] whitespace-nowrap">
                        {lot.lotCode}
                      </span>
                      {routedHere && (
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                          Gửi đích danh
                        </span>
                      )}
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {quantity(lot.remainingReceivableKg ?? lot.initialQuantity)} / {quantity(lot.initialQuantity)} kg
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] font-medium text-[#45564D]">
                      {lot.productName || lot.productId}
                    </p>
                  </div>
                  {canOperate && onReceiveLot && (
                    <Button
                      size="sm"
                      disabled={!warehouseActive}
                      className="h-7 shrink-0 px-2.5 text-[11px]"
                      onClick={() => onReceiveLot(lot.id)}
                    >
                      Nhập kho
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {pickupShipments.length > 0 && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-950">
              <Truck size={15} className="text-sky-700" />
              <span>
                Chuyến vận chuyển sắp đến lấy hàng tại{" "}
                <strong>{warehouseName || "kho này"}</strong> ({pickupShipments.length} chuyến)
              </span>
            </div>
            <Link
              href="/dashboard/distributor/messages"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 hover:underline"
            >
              <MessageCircle size={12} />
              Mở Hộp Thư Điều Phối
            </Link>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {pickupShipments.slice(0, 4).map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200/80 bg-white px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold text-[#16261E]">{s.shipmentCode}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                        s.handedOver
                          ? "bg-emerald-100 text-emerald-900"
                          : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {s.handedOver ? "Đã bàn giao" : "Chờ kho bàn giao"}
                    </span>
                    {s.temperatureC != null && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-900">
                        <Thermometer size={10} />
                        {s.temperatureC}°C
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-[#45564D]">
                    Tài xế <strong>{s.driverName}</strong> ({s.vehicleNumber})
                    {s.orderCodes ? ` · Đơn: ${s.orderCodes}` : ""}
                  </p>
                  <p className="truncate text-[11px] text-[#576B60]">
                    Đích: {s.destination}
                  </p>
                </div>
                {!s.handedOver && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 shrink-0 px-2.5 text-[11px]"
                    onClick={onJumpOrders}
                  >
                    Xuất &amp; Bàn giao
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {defectReports.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-950">
              <MessageSquareWarning size={15} className="text-rose-600" />
              <span>
                Đối soát &amp; Khiếu nại hàng lỗi với Nông trại ({defectReports.length} lô)
              </span>
            </div>
            <span className="text-[11px] text-rose-800">
              Đồng bộ 2 chiều từ trang Tồn Kho Nông dân
            </span>
          </div>
          <div className="space-y-2">
            {defectReports.slice(0, 5).map((report) => {
              const isDisputed = report.defectAckStatus === "DISPUTED";
              const isConfirmed = report.defectAckStatus === "CONFIRMED";
              const isResolved = report.defectAckStatus === "RESOLVED";
              const badgeClass = isDisputed
                ? "bg-rose-600 text-white"
                : isConfirmed
                  ? "bg-emerald-100 text-emerald-900"
                  : isResolved
                    ? "bg-sky-100 text-sky-900"
                    : "bg-amber-100 text-amber-900";
              const badgeLabel = isDisputed
                ? "Nông dân khiếu nại"
                : isConfirmed
                  ? "Nông dân đã xác nhận"
                  : isResolved
                    ? "Kho đã chốt đối soát"
                    : "Chờ Nông dân xác nhận";
              return (
                <div
                  key={report.lotCode}
                  className={`rounded-lg border bg-white p-3 text-xs ${
                    isDisputed ? "border-rose-300 shadow-2xs" : "border-rose-200/70"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {report.defectEvidenceUrl && (
                        <a
                          href={resolveBackendUrl(report.defectEvidenceUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0"
                          title="Mở ảnh bằng chứng cỡ lớn"
                        >
                          <img
                            src={resolveBackendUrl(report.defectEvidenceUrl)}
                            alt={`Ảnh lỗi ${report.lotCode}`}
                            className="h-12 w-16 rounded border border-rose-200 object-cover"
                          />
                        </a>
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-[#16261E]">
                            {report.lotCode}
                          </span>
                          <span className="font-semibold text-[#16261E]">
                            {report.productName}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${badgeClass}`}>
                            {badgeLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#576B60]">
                          Đạt{" "}
                          <strong className="text-emerald-800">
                            {quantity(report.receivedGoodKg)} / {quantity(report.declaredKg)} kg
                          </strong>{" "}
                          · Hư hỏng{" "}
                          <strong className="text-rose-700">
                            {quantity(report.damagedKg)} kg
                          </strong>
                          {report.defectNote ? ` · Lý do kho: ${report.defectNote}` : ""}
                        </p>
                        {report.defectAckNote && (
                          <p className="text-[11px] text-rose-900">
                            <strong>Phản hồi Nông trại:</strong> {report.defectAckNote}
                          </p>
                        )}
                        {report.defectResolutionNote && (
                          <p className="text-[11px] text-sky-900">
                            <strong>Kho chốt đối soát ({report.defectResolvedBy ?? "Thủ kho"}):</strong>{" "}
                            {report.defectResolutionNote}
                          </p>
                        )}
                      </div>
                    </div>
                    {canOperate && onResolveDefectReport && isDisputed && resolvingCode !== report.lotCode && (
                      <Button
                        size="sm"
                        className="h-7 shrink-0 px-2.5 text-[11px]"
                        onClick={() => {
                          setResolvingCode(report.lotCode);
                          setResolveNote("");
                        }}
                      >
                        <CheckCircle2 size={13} />
                        Phản hồi &amp; chốt
                      </Button>
                    )}
                  </div>
                  {resolvingCode === report.lotCode && onResolveDefectReport && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-rose-100 pt-2.5">
                      <Input
                        value={resolveNote}
                        onChange={(e) => setResolveNote(e.target.value)}
                        placeholder="Nhập kết quả kiểm tra lại & phương án chốt đối soát gửi Nông trại..."
                        className="h-8 flex-1 min-w-[220px] text-xs"
                      />
                      <Button
                        size="sm"
                        disabled={submittingResolve || !resolveNote.trim()}
                        className="h-8 text-xs"
                        onClick={async () => {
                          setSubmittingResolve(true);
                          try {
                            const ok = await onResolveDefectReport(
                              report.lotCode,
                              resolveNote.trim()
                            );
                            if (ok) {
                              setResolvingCode(null);
                              setResolveNote("");
                            }
                          } finally {
                            setSubmittingResolve(false);
                          }
                        }}
                      >
                        {submittingResolve ? "Đang gửi..." : "Gửi chốt đối soát"}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-8 text-xs"
                        onClick={() => {
                          setResolvingCode(null);
                          setResolveNote("");
                        }}
                      >
                        Hủy
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {/* 1. Orders awaiting pick/handover */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <PackageCheck size={14} className="text-[#166534]" />
                Đơn giữ hàng chờ xuất
              </span>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-xs font-bold text-emerald-900">
                {activeReservations.length}
              </span>
            </div>
            {activeReservations.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#576B60]">
                Không còn giữ hàng đơn nào chờ xuất bàn giao.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {activeReservations.slice(0, 3).map((r) => {
                  const remainKg = roundKg(
                    r.lines.reduce(
                      (sum, l) =>
                        sum + Math.max(0, l.quantityKg - (l.dispatchedKg ?? 0)),
                      0
                    )
                  );
                  return (
                    <li
                      key={r.id}
                      className="flex items-center justify-between rounded-lg border border-[#E4DFD5] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-semibold text-[#16261E]">
                        #{r.orderCode || r.orderId}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-[#166534]">
                        {quantity(remainKg)} kg
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <button
            type="button"
            onClick={onJumpOrders}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#166534] hover:underline"
          >
            Mở hàng đợi xuất &amp; bàn giao
            <ArrowRight size={12} />
          </button>
        </div>

        {/* 2. Incoming inter-warehouse transfers */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <Truck size={14} className="text-sky-700" />
                Chuyển kho đang tới
              </span>
              <span className="rounded-full bg-sky-100 px-2 py-0.5 font-mono text-xs font-bold text-sky-900">
                {incomingTransfers.length}
              </span>
            </div>
            {incomingTransfers.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#576B60]">
                Không có chuyến chuyển kho nội bộ nào đang đi tới.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {incomingTransfers.slice(0, 3).map((d) => {
                  const totalKg = roundKg(
                    d.lines.reduce((s, l) => s + l.quantityKg, 0)
                  );
                  const fromName =
                    warehouseNamesById?.get(d.warehouseId) ?? "Kho nguồn";
                  return (
                    <li
                      key={d.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#16261E]">
                          Từ {fromName}
                        </p>
                        <p className="text-[11px] text-[#576B60]">
                          {quantity(totalKg)} kg
                          {d.shipmentCode ? ` · ${d.shipmentCode}` : ""}
                        </p>
                      </div>
                      {canOperate && (
                        <Button
                          size="sm"
                          className="h-7 shrink-0 px-2 text-[11px]"
                          onClick={() => onReceiveTransfer(d)}
                        >
                          Nhận
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="mt-3 text-[11px] text-[#576B60]">
            Nhận đủ sẽ tự động đóng chuyến vận chuyển liên kho.
          </p>
        </div>

        {/* 3. Pending draft documents */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <FileClock size={14} className="text-amber-700" />
                Phiếu nháp chờ duyệt
              </span>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-xs font-bold text-amber-900">
                {pendingDrafts.length}
              </span>
            </div>
            {pendingDrafts.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#576B60]">
                Mọi phiếu chứng từ đã được xác nhận hoặc xử lý xong.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {pendingDrafts.slice(0, 3).map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenDocument(d)}
                      className="min-w-0 text-left hover:underline"
                    >
                      <p className="truncate font-semibold text-[#16261E]">
                        {DOC_TYPE_LABELS[d.type]} · #{d.id.slice(0, 6)}
                      </p>
                      <p className="text-[11px] text-[#576B60]">
                        {formatTime(d.createdAt)}
                      </p>
                    </button>
                    <ClipboardCheck size={14} className="shrink-0 text-amber-700" />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            onClick={onJumpDrafts}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline"
          >
            Xem toàn bộ phiếu nháp
            <ArrowRight size={12} />
          </button>
        </div>

        {/* 4. Cold-chain & risk alerts */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <AlertTriangle size={14} className="text-rose-700" />
                Cảnh báo chuỗi lạnh &amp; tồn
              </span>
              <span
                className={
                  "rounded-full px-2 py-0.5 font-mono text-xs font-bold " +
                  (criticalAlerts.length > 0
                    ? "bg-rose-600 text-white"
                    : openAlerts.length > 0
                    ? "bg-rose-100 text-rose-900"
                    : "bg-emerald-100 text-emerald-900")
                }
              >
                {openAlerts.length}
              </span>
            </div>
            {openAlerts.length === 0 ? (
              <p className="mt-2.5 text-xs text-emerald-800">
                Chuỗi lạnh và tồn kho đang ổn định, không có cảnh báo mở.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {openAlerts.slice(0, 3).map((a) => (
                  <li
                    key={a.id}
                    className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-rose-800">
                        {a.severity}
                      </span>
                      <span className="text-[10px] text-[#576B60]">
                        {formatTime(a.updatedAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-[#16261E]">
                      {a.message}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            onClick={onJumpAlerts}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-rose-800 hover:underline"
          >
            Xử lý cảnh báo &amp; đối soát
            <ArrowRight size={12} />
          </button>
        </div>
      </div>
    </section>
  );
}
