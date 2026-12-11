"use client";

import { useEffect } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { resolveBackendUrl } from "@/lib/api";
import {
  DOC_TYPE_LABELS,
  STATUS_NAMES,
  formatTime,
  quantity,
} from "./warehouse-utils";
import type { Warehouse, WarehouseDocument } from "@/types/warehouse";

interface LotMeta {
  productId?: string;
  productName?: string;
  lotCode?: string;
}

interface Props {
  document: WarehouseDocument;
  warehouse?: Warehouse;
  targetWarehouse?: Warehouse;
  locationLabel: (locationId: string) => string;
  getLotMeta: (lotId: string) => LotMeta | undefined;
  onClose: () => void;
}

export function WarehouseVoucherPrintModal({
  document: doc,
  warehouse,
  targetWarehouse,
  locationLabel,
  getLotMeta,
  onClose,
}: Props) {
  const isInbound = doc.type === "INBOUND";
  const totalKg = doc.lines.reduce(
    (sum, line) => sum + (line.quantityKg ?? 0),
    0
  );
  const totalDamagedKg = doc.lines.reduce(
    (sum, line) => sum + (line.damagedKg ?? 0),
    0
  );
  const totalDeclaredKg = totalKg + totalDamagedKg;
  const hasDefect = isInbound && totalDamagedKg > 0;
  const titleLabel =
    isInbound && hasDefect
      ? "Biên bản kiểm nhận nhập kho & báo hàng lỗi"
      : `Phiếu ${DOC_TYPE_LABELS[doc.type].toLowerCase()}`;

  useEffect(() => {
    const cleanup = () => {
      document.body.classList.remove("printing-warehouse-voucher");
    };
    window.addEventListener("afterprint", cleanup);
    return () => {
      window.removeEventListener("afterprint", cleanup);
      cleanup();
    };
  }, []);

  function handlePrint() {
    document.body.classList.add("printing-warehouse-voucher");
    window.print();
  }

  return (
    <Modal
      size="wide"
      title={`In phiếu kho · #${doc.id.slice(0, 8).toUpperCase()}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div
          id="warehouse-print-voucher"
          className="space-y-4 border border-slate-300 bg-white p-5 text-slate-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                AgriTrace Cold-Chain Warehouse
              </p>
              <h3 className="mt-0.5 text-lg font-bold uppercase text-slate-900">
                {titleLabel}
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Kho thực hiện: <strong>{warehouse?.name ?? "—"}</strong>
                {warehouse?.code ? ` (${warehouse.code})` : ""}
                {warehouse?.location ? ` · ${warehouse.location}` : ""}
              </p>
              {doc.type === "TRANSFER" && targetWarehouse && (
                <p className="mt-0.5 text-xs text-slate-600">
                  Kho nhận đích:{" "}
                  <strong>
                    {targetWarehouse.code ? `[${targetWarehouse.code}] ` : ""}
                    {targetWarehouse.name}
                  </strong>
                  {targetWarehouse.location ? ` · ${targetWarehouse.location}` : ""}
                </p>
              )}
            </div>
            <div className="space-y-0.5 text-right text-xs text-slate-600">
              <p>
                Mã phiếu:{" "}
                <strong className="font-mono text-slate-900">
                  {doc.id.slice(0, 8).toUpperCase()}
                </strong>
              </p>
              <p>Ngày lập: {formatTime(doc.createdAt)}</p>
              {doc.confirmedAt && (
                <p>Xác nhận lúc: {formatTime(doc.confirmedAt)}</p>
              )}
              <p>
                Trạng thái:{" "}
                <strong>{STATUS_NAMES[doc.status] ?? doc.status}</strong>
              </p>
              {doc.shipmentCode && (
                <p>
                  Mã chuyến giao: <strong>{doc.shipmentCode}</strong>
                </p>
              )}
              {doc.handoverReference && (
                <p>
                  Biên bản bàn giao: <strong>{doc.handoverReference}</strong>
                </p>
              )}
            </div>
          </div>

          {doc.note && (
            <p className="border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
              <strong>Lý do / Ghi chú chung:</strong> {doc.note}
            </p>
          )}

          {hasDefect && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950">
              <p className="font-bold">
                Biên bản đối chiếu hàng lỗi đầu vào: Khai báo {quantity(totalDeclaredKg)} kg · Đạt chuẩn nhập kho{" "}
                <span className="text-emerald-800">{quantity(totalKg)} kg</span> · Hư hỏng/loại bỏ{" "}
                <span className="text-rose-700">{quantity(totalDamagedKg)} kg</span>
                {totalDeclaredKg > 0
                  ? ` (${Math.round((totalDamagedKg / totalDeclaredKg) * 1000) / 10}%)`
                  : ""}
              </p>
              <p className="mt-1 text-[11px] text-rose-900">
                Chỉ sản lượng đạt chuẩn được hạch toán vào tồn kho bán. Sản lượng hư hỏng đã được tách loại và đồng bộ thông báo + Gmail về Nông trại để xác nhận đối soát.
              </p>
            </div>
          )}

          <table className="w-full border-collapse border border-slate-300 text-left text-xs">
            <thead>
              <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
                <th className="border-r border-slate-300 px-2.5 py-1.5 font-semibold">
                  STT
                </th>
                <th className="border-r border-slate-300 px-2.5 py-1.5 font-semibold">
                  Sản phẩm
                </th>
                <th className="border-r border-slate-300 px-2.5 py-1.5 font-semibold">
                  Mã lô
                </th>
                <th className="border-r border-slate-300 px-2.5 py-1.5 font-semibold">
                  Gian &amp; Vị trí
                </th>
                {doc.type === "TRANSFER" && (
                  <th className="border-r border-slate-300 px-2.5 py-1.5 font-semibold">
                    Vị trí đích
                  </th>
                )}
                {isInbound ? (
                  <>
                    <th className="border-r border-slate-300 px-2.5 py-1.5 text-right font-semibold">
                      Khai báo (kg)
                    </th>
                    <th className="border-r border-slate-300 px-2.5 py-1.5 text-right font-semibold">
                      Đạt chuẩn (kg)
                    </th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">
                      Hư hỏng / Lỗi (kg)
                    </th>
                  </>
                ) : (
                  <th className="px-2.5 py-1.5 text-right font-semibold">
                    Số lượng (kg)
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {doc.lines.map((line, index) => {
                const meta = getLotMeta(line.lotId);
                const lineDamaged = line.damagedKg ?? 0;
                const lineDeclared = (line.quantityKg ?? 0) + lineDamaged;
                return (
                  <tr key={index}>
                    <td className="border-r border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-slate-500">
                      {index + 1}
                    </td>
                    <td className="border-r border-slate-200 px-2.5 py-1.5 font-medium text-slate-900">
                      <p>{meta?.productName || meta?.productId || "Nông sản"}</p>
                      {lineDamaged > 0 && line.defectReason && (
                        <p className="mt-0.5 text-[11px] font-normal text-rose-800">
                          Lý do lỗi: <strong>{line.defectReason}</strong>
                        </p>
                      )}
                      {line.defectEvidenceUrl && (
                        <div className="mt-1.5">
                          <img
                            src={resolveBackendUrl(line.defectEvidenceUrl)}
                            alt={`Ảnh bằng chứng lỗi ${meta?.lotCode ?? ""}`}
                            className="h-16 w-24 rounded border border-rose-200 object-cover"
                          />
                        </div>
                      )}
                    </td>
                    <td className="border-r border-slate-200 px-2.5 py-1.5 font-mono text-slate-700">
                      {meta?.lotCode ?? line.lotId.slice(0, 8)}
                    </td>
                    <td className="border-r border-slate-200 px-2.5 py-1.5">
                      {locationLabel(line.locationId)}
                    </td>
                    {doc.type === "TRANSFER" && (
                      <td className="border-r border-slate-200 px-2.5 py-1.5">
                        {line.targetLocationId
                          ? locationLabel(line.targetLocationId)
                          : "—"}
                      </td>
                    )}
                    {isInbound ? (
                      <>
                        <td className="border-r border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-slate-700">
                          {quantity(lineDeclared)}
                        </td>
                        <td className="border-r border-slate-200 px-2.5 py-1.5 text-right font-semibold tabular-nums text-emerald-800">
                          {quantity(line.quantityKg)}
                        </td>
                        <td
                          className={`px-2.5 py-1.5 text-right font-semibold tabular-nums ${
                            lineDamaged > 0 ? "text-rose-700" : "text-slate-400"
                          }`}
                        >
                          {quantity(lineDamaged)}
                        </td>
                      </>
                    ) : (
                      <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">
                        {quantity(line.quantityKg)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50 font-semibold">
                <td
                  colSpan={doc.type === "TRANSFER" ? 5 : 4}
                  className="border-r border-slate-300 px-2.5 py-1.5 text-right"
                >
                  Tổng cộng ({doc.lines.length} dòng):
                </td>
                {isInbound ? (
                  <>
                    <td className="border-r border-slate-300 px-2.5 py-1.5 text-right tabular-nums text-slate-800">
                      {quantity(totalDeclaredKg)} kg
                    </td>
                    <td className="border-r border-slate-300 px-2.5 py-1.5 text-right tabular-nums text-emerald-800">
                      {quantity(totalKg)} kg
                    </td>
                    <td
                      className={`px-2.5 py-1.5 text-right tabular-nums ${
                        totalDamagedKg > 0 ? "text-rose-700" : "text-slate-500"
                      }`}
                    >
                      {quantity(totalDamagedKg)} kg
                    </td>
                  </>
                ) : (
                  <td className="px-2.5 py-1.5 text-right tabular-nums text-emerald-800">
                    {quantity(totalKg)} kg
                  </td>
                )}
              </tr>
            </tfoot>
          </table>

          <div className="grid grid-cols-3 gap-4 pt-4 text-center text-xs text-slate-600">
            <div>
              <p className="font-semibold text-slate-800">Người lập phiếu</p>
              <p className="mt-0.5 text-[11px]">{doc.createdBy}</p>
              <div className="mt-10 border-t border-dashed border-slate-300 pt-1">
                Ký &amp; ghi rõ họ tên
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-800">Thủ kho kiểm nhận</p>
              <p className="mt-0.5 text-[11px]">{doc.confirmedBy ?? "Chưa xác nhận"}</p>
              <div className="mt-10 border-t border-dashed border-slate-300 pt-1">
                Ký &amp; ghi rõ họ tên
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-800">
                {isInbound ? "Đại diện Nông trại / Tài xế" : "Bên giao / nhận"}
              </p>
              <p className="mt-0.5 text-[11px]">{doc.handoverBy ?? "Xác nhận đối chiếu"}</p>
              <div className="mt-10 border-t border-dashed border-slate-300 pt-1">
                Ký &amp; ghi rõ họ tên
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 print:hidden">
          <Button type="button" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
          <Button type="button" onClick={handlePrint}>
            <Printer size={15} />
            In biên bản (Ctrl+P)
          </Button>
        </div>
      </div>
    </Modal>
  );
}
