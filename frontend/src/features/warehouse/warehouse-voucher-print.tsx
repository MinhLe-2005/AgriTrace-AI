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
          className="space-y-4 rounded-2xl border border-[#E4DFD5] bg-white p-5 text-[#16261E] shadow-2xs print:rounded-none print:border-slate-300 print:shadow-none"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4DFD5] pb-3 print:border-slate-300">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#166534]">
                AgriTrace Cold-Chain Warehouse
              </p>
              <h3 className="mt-0.5 text-lg font-bold uppercase text-[#16261E]">
                {titleLabel}
              </h3>
              <p className="mt-1 text-xs text-[#576B60]">
                Kho:{" "}
                <strong className="text-[#16261E]">
                  {warehouse?.name ?? "—"}
                </strong>
                {warehouse?.code ? ` (${warehouse.code})` : ""}
                {warehouse?.location ? ` · ${warehouse.location}` : ""}
              </p>
              {doc.type === "TRANSFER" && targetWarehouse && (
                <p className="mt-0.5 text-xs text-[#576B60]">
                  Kho nhận:{" "}
                  <strong className="text-[#16261E]">
                    {targetWarehouse.code ? `[${targetWarehouse.code}] ` : ""}
                    {targetWarehouse.name}
                  </strong>
                  {targetWarehouse.location
                    ? ` · ${targetWarehouse.location}`
                    : ""}
                </p>
              )}
            </div>
            <div className="space-y-0.5 text-right text-xs text-[#576B60]">
              <p>
                Mã phiếu:{" "}
                <strong className="font-mono text-[#16261E]">
                  {doc.id.slice(0, 8).toUpperCase()}
                </strong>
              </p>
              <p>Ngày lập: {formatTime(doc.createdAt)}</p>
              {doc.confirmedAt && (
                <p>Xác nhận: {formatTime(doc.confirmedAt)}</p>
              )}
              <p>
                Trạng thái:{" "}
                <strong className="text-[#16261E]">
                  {STATUS_NAMES[doc.status] ?? doc.status}
                </strong>
              </p>
              {doc.shipmentCode && (
                <p>
                  Mã chuyến:{" "}
                  <strong className="font-mono text-[#16261E]">
                    {doc.shipmentCode}
                  </strong>
                </p>
              )}
              {doc.handoverReference && (
                <p>
                  Biên bản:{" "}
                  <strong className="text-[#16261E]">
                    {doc.handoverReference}
                  </strong>
                </p>
              )}
            </div>
          </div>

          {doc.note && (
            <p className="rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-3 py-2 text-xs text-[#16261E] print:rounded-none print:border-slate-200 print:bg-slate-50">
              <strong className="text-[#576B60]">Ghi chú:</strong> {doc.note}
            </p>
          )}

          {hasDefect && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950 print:rounded-none">
              <p className="font-semibold">
                Đối chiếu hàng lỗi: Khai báo {quantity(totalDeclaredKg)} kg · Đạt{" "}
                <span className="text-[#166534]">{quantity(totalKg)} kg</span> · Lỗi{" "}
                <span className="text-rose-700">{quantity(totalDamagedKg)} kg</span>
                {totalDeclaredKg > 0
                  ? ` (${Math.round((totalDamagedKg / totalDeclaredKg) * 1000) / 10}%)`
                  : ""}
              </p>
              <p className="mt-0.5 text-[11px] text-rose-900">
                Chỉ hạch toán phần đạt chuẩn vào tồn kho; phần lỗi đã tách đối soát Nông trại.
              </p>
            </div>
          )}

          <table className="w-full border-collapse border border-[#E4DFD5] text-left text-xs print:border-slate-300">
            <thead>
              <tr className="border-b border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D] print:border-slate-300 print:bg-slate-100">
                <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 font-semibold print:border-slate-300">
                  STT
                </th>
                <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 font-semibold print:border-slate-300">
                  Sản phẩm
                </th>
                <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 font-semibold print:border-slate-300">
                  Mã lô
                </th>
                <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 font-semibold print:border-slate-300">
                  Vị trí
                </th>
                {doc.type === "TRANSFER" && (
                  <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 font-semibold print:border-slate-300">
                    Vị trí đích
                  </th>
                )}
                {isInbound ? (
                  <>
                    <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 text-right font-semibold print:border-slate-300">
                      Khai báo (kg)
                    </th>
                    <th className="border-r border-[#E4DFD5] px-2.5 py-1.5 text-right font-semibold print:border-slate-300">
                      Đạt chuẩn (kg)
                    </th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">
                      Lỗi (kg)
                    </th>
                  </>
                ) : (
                  <th className="px-2.5 py-1.5 text-right font-semibold">
                    Số lượng (kg)
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] print:divide-slate-200">
              {doc.lines.map((line, index) => {
                const meta = getLotMeta(line.lotId);
                const lineDamaged = line.damagedKg ?? 0;
                const lineDeclared = (line.quantityKg ?? 0) + lineDamaged;
                return (
                  <tr key={index}>
                    <td className="border-r border-[#EFECE4] px-2.5 py-1.5 text-right tabular-nums text-[#576B60] print:border-slate-200">
                      {index + 1}
                    </td>
                    <td className="border-r border-[#EFECE4] px-2.5 py-1.5 font-medium text-[#16261E] print:border-slate-200">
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
                    <td className="border-r border-[#EFECE4] px-2.5 py-1.5 font-mono text-[#576B60] print:border-slate-200">
                      {meta?.lotCode ?? line.lotId.slice(0, 8)}
                    </td>
                    <td className="border-r border-[#EFECE4] px-2.5 py-1.5 print:border-slate-200">
                      {locationLabel(line.locationId)}
                    </td>
                    {doc.type === "TRANSFER" && (
                      <td className="border-r border-[#EFECE4] px-2.5 py-1.5 print:border-slate-200">
                        {line.targetLocationId
                          ? locationLabel(line.targetLocationId)
                          : "—"}
                      </td>
                    )}
                    {isInbound ? (
                      <>
                        <td className="border-r border-[#EFECE4] px-2.5 py-1.5 text-right tabular-nums text-[#576B60] print:border-slate-200">
                          {quantity(lineDeclared)}
                        </td>
                        <td className="border-r border-[#EFECE4] px-2.5 py-1.5 text-right font-semibold tabular-nums text-[#166534] print:border-slate-200">
                          {quantity(line.quantityKg)}
                        </td>
                        <td
                          className={`px-2.5 py-1.5 text-right font-semibold tabular-nums ${
                            lineDamaged > 0 ? "text-rose-700" : "text-[#8B978E]"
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
              <tr className="border-t border-[#E4DFD5] bg-[#FBF9F5] font-semibold print:border-slate-300 print:bg-slate-50">
                <td
                  colSpan={doc.type === "TRANSFER" ? 5 : 4}
                  className="border-r border-[#E4DFD5] px-2.5 py-1.5 text-right print:border-slate-300"
                >
                  Tổng cộng ({doc.lines.length} dòng):
                </td>
                {isInbound ? (
                  <>
                    <td className="border-r border-[#E4DFD5] px-2.5 py-1.5 text-right tabular-nums text-[#16261E] print:border-slate-300">
                      {quantity(totalDeclaredKg)} kg
                    </td>
                    <td className="border-r border-[#E4DFD5] px-2.5 py-1.5 text-right tabular-nums text-[#166534] print:border-slate-300">
                      {quantity(totalKg)} kg
                    </td>
                    <td
                      className={`px-2.5 py-1.5 text-right tabular-nums ${
                        totalDamagedKg > 0 ? "text-rose-700" : "text-[#576B60]"
                      }`}
                    >
                      {quantity(totalDamagedKg)} kg
                    </td>
                  </>
                ) : (
                  <td className="px-2.5 py-1.5 text-right tabular-nums text-[#166534]">
                    {quantity(totalKg)} kg
                  </td>
                )}
              </tr>
            </tfoot>
          </table>

          <div className="grid grid-cols-3 gap-4 pt-4 text-center text-xs text-[#576B60]">
            <div>
              <p className="font-semibold text-[#16261E]">Người lập phiếu</p>
              <p className="mt-0.5 text-[11px]">{doc.createdBy}</p>
              <div className="mt-10 border-t border-dashed border-[#E4DFD5] pt-1 print:border-slate-300">
                Ký &amp; ghi rõ họ tên
              </div>
            </div>
            <div>
              <p className="font-semibold text-[#16261E]">Thủ kho kiểm nhận</p>
              <p className="mt-0.5 text-[11px]">{doc.confirmedBy ?? "Chưa xác nhận"}</p>
              <div className="mt-10 border-t border-dashed border-[#E4DFD5] pt-1 print:border-slate-300">
                Ký &amp; ghi rõ họ tên
              </div>
            </div>
            <div>
              <p className="font-semibold text-[#16261E]">
                {isInbound ? "Đại diện Nông trại / Tài xế" : "Bên giao / nhận"}
              </p>
              <p className="mt-0.5 text-[11px]">{doc.handoverBy ?? "Xác nhận đối chiếu"}</p>
              <div className="mt-10 border-t border-dashed border-[#E4DFD5] pt-1 print:border-slate-300">
                Ký &amp; ghi rõ họ tên
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#E4DFD5] pt-3 print:hidden">
          <Button type="button" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
          <Button
            type="button"
            className="bg-[#166534] text-white hover:bg-[#14532D]"
            onClick={handlePrint}
          >
            <Printer size={15} />
            In phiếu (Ctrl+P)
          </Button>
        </div>
      </div>
    </Modal>
  );
}
