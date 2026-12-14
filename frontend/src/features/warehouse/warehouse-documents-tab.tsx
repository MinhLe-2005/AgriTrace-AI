"use client";

import { useMemo } from "react";
import { Download, Printer, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
  DOC_TYPE_LABELS,
  STATUS_NAMES,
  WarehouseErrorNotice,
  WarehouseStatusBadge,
  WarehouseTable,
  downloadCsv,
  formatTime,
  quantity,
} from "./warehouse-utils";
import type { DocumentType, WarehouseDocument } from "@/types/warehouse";

interface Props {
  warehouseId: string;
  warehouseName?: string;
  warehouseActive?: boolean;
  warehouseNamesById?: Map<string, string>;
  documents: WarehouseDocument[];
  error: unknown;
  busy: boolean;
  actionLoadingId: string | null;
  typeFilter: "ALL" | DocumentType;
  statusFilter: string;
  onTypeFilterChange: (next: "ALL" | DocumentType) => void;
  onStatusFilterChange: (next: string) => void;
  onCreateDocument: (type: DocumentType) => void;
  onOpenDetail: (doc: WarehouseDocument) => void;
  onOpenPrint: (doc: WarehouseDocument) => void;
  onEditDraft: (doc: WarehouseDocument) => void;
  onConfirmDocument: (doc: WarehouseDocument) => void;
  onRequestCancel: (doc: WarehouseDocument) => void;
  onReceiveTransfer: (doc: WarehouseDocument) => void;
  onHandover: (doc: WarehouseDocument) => void;
  onAttachShipment: (doc: WarehouseDocument) => void;
}

export function WarehouseDocumentsTab({
  warehouseId,
  warehouseName,
  warehouseActive = true,
  warehouseNamesById,
  documents,
  error,
  busy,
  actionLoadingId,
  typeFilter,
  statusFilter,
  onTypeFilterChange,
  onStatusFilterChange,
  onCreateDocument,
  onOpenDetail,
  onOpenPrint,
  onEditDraft,
  onConfirmDocument,
  onRequestCancel,
  onReceiveTransfer,
  onHandover,
  onAttachShipment,
}: Props) {
  const filteredDocuments = useMemo(() => {
    return documents.filter((d) => {
      if (typeFilter !== "ALL" && d.type !== typeFilter) return false;
      if (statusFilter !== "ALL" && d.status !== statusFilter) return false;
      return true;
    });
  }, [documents, typeFilter, statusFilter]);

  function handleExportCsv() {
    downloadCsv(
      `chung-tu-kho-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Kho",
        "Mã phiếu",
        "Loại phiếu",
        "Thời gian",
        "Trạng thái",
        "Biên bản bàn giao",
        "Mã chuyến giao",
        "Ghi chú",
        "Người lập",
      ],
      filteredDocuments.map((d) => [
        warehouseName ?? "",
        d.id.slice(0, 8),
        DOC_TYPE_LABELS[d.type],
        formatTime(d.createdAt),
        STATUS_NAMES[d.status] ?? d.status,
        d.handoverReference ?? "",
        d.shipmentCode ?? "",
        d.note ?? "",
        d.createdBy,
      ])
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold text-[#576B60]">Lập phiếu:</span>
          {(Object.keys(DOC_TYPE_LABELS) as DocumentType[]).map((t) => (
            <Button
              key={t}
              size="sm"
              variant="secondary"
              disabled={!warehouseActive}
              className="h-8 whitespace-nowrap bg-[#FBF9F5] px-2.5 text-xs hover:bg-[#F4F1EA]"
              onClick={() => onCreateDocument(t)}
            >
              + {DOC_TYPE_LABELS[t]}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            aria-label="Lọc loại chứng từ"
            className="h-8 w-auto bg-[#FBF9F5] px-2.5 text-xs"
            value={typeFilter}
            onChange={(e) =>
              onTypeFilterChange(e.target.value as "ALL" | DocumentType)
            }
          >
            <option value="ALL">Mọi loại phiếu</option>
            {(Object.keys(DOC_TYPE_LABELS) as DocumentType[]).map((t) => (
              <option key={t} value={t}>
                {DOC_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Lọc trạng thái chứng từ"
            className="h-8 w-auto bg-[#FBF9F5] px-2.5 text-xs"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            <option value="ALL">Mọi trạng thái</option>
            <option value="DRAFT">Bản nháp</option>
            <option value="CONFIRMED">Đã xác nhận</option>
            <option value="IN_TRANSIT">Đang vận chuyển</option>
            <option value="HANDED_OVER">Đã bàn giao</option>
            <option value="RECEIVED">Đã nhận đủ</option>
            <option value="CANCELLED">Đã hủy</option>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!filteredDocuments.length}
            onClick={handleExportCsv}
            className="h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <Download size={13} />
            Xuất CSV
          </Button>
        </div>
      </div>

      <WarehouseErrorNotice error={error} />
      <WarehouseTable
        head={["Mã", "Loại", "Thời gian", "Trạng thái", "Ghi chú", "Thao tác"]}
        empty={!filteredDocuments.length}
      >
        {filteredDocuments.map((d) => (
          <tr key={d.id}>
            <td>
              <button
                type="button"
                className="font-mono text-xs font-semibold text-[#166534] underline-offset-2 hover:underline"
                onClick={() => onOpenDetail(d)}
              >
                {d.id.slice(0, 8)}
              </button>
            </td>
            <td>
              <span className="font-semibold text-[#16261E]">
                {DOC_TYPE_LABELS[d.type]}
              </span>
              {d.type === "INBOUND" && (() => {
                const goodTotal = d.lines.reduce((n, l) => n + l.quantityKg, 0);
                const dmgTotal = d.lines.reduce((n, l) => n + (l.damagedKg ?? 0), 0);
                const reason = d.lines.map((l) => l.defectReason).filter(Boolean).join("; ");
                return (
                  <div className="mt-0.5 text-xs text-[#576B60]">
                    Đạt {quantity(goodTotal)} kg
                    {dmgTotal > 0 && (
                      <span
                        className="ml-1.5 inline-flex rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800"
                        title={reason || undefined}
                      >
                        Lỗi {quantity(dmgTotal)} kg
                      </span>
                    )}
                  </div>
                );
              })()}
              {d.type === "TRANSFER" && (
                <div className="mt-0.5 text-xs text-[#576B60]">
                  {d.warehouseId === warehouseId && d.targetWarehouseId === warehouseId
                    ? "Đổi kệ nội bộ"
                    : d.targetWarehouseId === warehouseId
                      ? `Từ ${warehouseNamesById?.get(d.warehouseId) ?? "kho khác"}`
                      : `Đến ${d.targetWarehouseId ? warehouseNamesById?.get(d.targetWarehouseId) ?? "kho khác" : "kho khác"}`}
                  {" · Nhận "}
                  {quantity(
                    d.lines.reduce((n, l) => n + (l.receivedKg ?? 0), 0)
                  )}
                  {" / "}
                  {quantity(d.lines.reduce((n, l) => n + l.quantityKg, 0))}
                  {" kg"}
                </div>
              )}
            </td>
            <td className="whitespace-nowrap text-xs tabular-nums text-[#576B60]">
              {formatTime(d.createdAt)}
            </td>
            <td>
              <div className="space-y-1">
                <WarehouseStatusBadge value={d.status} />
                {d.handoverReference && (
                  <p className="text-[11px] text-[#576B60]">
                    BB:{" "}
                    <strong className="font-medium text-[#16261E]">
                      {d.handoverReference}
                    </strong>
                  </p>
                )}
                {d.shipmentCode && (
                  <p className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-900">
                    <Truck size={11} />
                    {d.shipmentCode}
                  </p>
                )}
              </div>
            </td>
            <td className="max-w-[260px] text-xs text-[#576B60]">
              {d.note || "—"}
            </td>
            <td>
              <div className="flex flex-nowrap items-center gap-1">
                {d.status === "DRAFT" && d.warehouseId === warehouseId && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 whitespace-nowrap px-2.5 text-xs"
                      disabled={
                        !warehouseActive ||
                        busy ||
                        actionLoadingId === `confirm-${d.id}` ||
                        actionLoadingId === `cancel-${d.id}`
                      }
                      onClick={() => onEditDraft(d)}
                    >
                      Sửa
                    </Button>
                    <Button
                      size="sm"
                      className="h-7 whitespace-nowrap bg-[#166534] px-2.5 text-xs text-white hover:bg-[#14532D]"
                      disabled={
                        actionLoadingId === `confirm-${d.id}` ||
                        actionLoadingId === `cancel-${d.id}`
                      }
                      onClick={() => onConfirmDocument(d)}
                    >
                      Xác nhận
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 whitespace-nowrap px-2 text-xs text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      disabled={
                        actionLoadingId === `confirm-${d.id}` ||
                        actionLoadingId === `cancel-${d.id}`
                      }
                      onClick={() => onRequestCancel(d)}
                    >
                      {actionLoadingId === `cancel-${d.id}`
                        ? "Đang hủy…"
                        : "Hủy"}
                    </Button>
                  </>
                )}
                {d.status === "IN_TRANSIT" &&
                  d.targetWarehouseId === warehouseId && (
                    <Button
                      size="sm"
                      className="h-7 whitespace-nowrap bg-[#166534] px-2.5 text-xs text-white hover:bg-[#14532D]"
                      disabled={actionLoadingId === `receive-${d.id}`}
                      onClick={() => onReceiveTransfer(d)}
                    >
                      {actionLoadingId === `receive-${d.id}`
                        ? "Đang nhận…"
                        : "Nhận hàng"}
                    </Button>
                  )}
                {((d.type === "OUTBOUND" && d.status === "CONFIRMED") ||
                  (d.type === "TRANSFER" && d.status === "IN_TRANSIT")) &&
                  d.warehouseId === warehouseId &&
                  !d.handoverReference && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 whitespace-nowrap px-2.5 text-xs"
                      disabled={busy}
                      onClick={() => onHandover(d)}
                    >
                      Bàn giao
                    </Button>
                  )}
                {((d.type === "OUTBOUND" && d.status === "HANDED_OVER") ||
                  (d.type === "TRANSFER" && d.status === "IN_TRANSIT")) &&
                  d.warehouseId === warehouseId &&
                  d.handoverReference &&
                  !d.shipmentCode && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 whitespace-nowrap px-2.5 text-xs"
                      disabled={busy}
                      onClick={() => onAttachShipment(d)}
                    >
                      Gắn chuyến
                    </Button>
                  )}
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 whitespace-nowrap px-2 text-xs text-[#576B60] hover:text-[#16261E]"
                  title="Xem & in phiếu kho"
                  onClick={() => onOpenPrint(d)}
                >
                  <Printer size={13} />
                  In
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </WarehouseTable>
    </>
  );
}
