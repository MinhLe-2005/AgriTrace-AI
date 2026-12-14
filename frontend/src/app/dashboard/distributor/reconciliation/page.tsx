"use client";

import { AlertTriangle, Banknote, CheckCircle2, RefreshCw, ShieldAlert, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DistributorPageHeader } from "@/components/distributor/distributor-ui";
import { getApiErrorMessage } from "@/lib/api";
import {
  distributorService,
  type CodReconciliationItem,
  type ColdChainIncidentItem,
} from "@/services/distributor.service";
import { toast } from "@/stores/toast-store";

const COD_STATUS_LABELS: Record<string, string> = {
  PENDING_COLLECTION: "Chờ thu tiền",
  COLLECTED: "Đã thu tiền",
  HANDED_OVER: "Đã bàn giao",
  VERIFIED: "Đã đối soát",
  DISCREPANCY: "Chênh lệch",
  CANCELLED: "Đã hủy",
};

const INCIDENT_STATUS_LABELS: Record<string, string> = {
  OPEN: "Mở",
  UNDER_REVIEW: "Đang xem xét",
  DECISION_MADE: "Đã quyết định",
  RETURN_SHIPMENT_CREATED: "Đã tạo chuyến hoàn",
  INVENTORY_ADJUSTED: "Đã điều chỉnh kho",
  COD_REFUND_ADJUSTED: "Đã điều chỉnh COD/Hoàn tiền",
  CLOSED: "Đã đóng",
};

function vnd(value: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value);
}

export default function DistributorReconciliationPage() {
  const [cods, setCods] = useState<CodReconciliationItem[]>([]);
  const [incidents, setIncidents] = useState<ColdChainIncidentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionModal, setActionModal] = useState<{
    mode: "collect" | "handOver";
    item: CodReconciliationItem;
  } | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [evidenceInput, setEvidenceInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [confirmChecked, setConfirmChecked] = useState(false);

  const loadAll = useCallback(() => {
    setLoading(true);
    Promise.all([distributorService.getCodReconciliations(), distributorService.getIncidents()])
      .then(([codList, incList]) => {
        setCods(codList);
        setIncidents(incList);
      })
      .catch(() => toast.error("Không tải được dữ liệu đối soát COD & sự cố."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function openActionModal(mode: "collect" | "handOver", item: CodReconciliationItem) {
    const defaultAmount =
      mode === "collect"
        ? item.expectedAmount
        : item.collectedAmount > 0
          ? item.collectedAmount
          : item.expectedAmount;
    setActionModal({ mode, item });
    setAmountInput(String(defaultAmount));
    setEvidenceInput(item.evidence ?? "");
    setNoteInput("");
    setConfirmChecked(false);
  }

  async function submitActionModal(event: React.FormEvent) {
    event.preventDefault();
    if (!actionModal) return;
    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      toast.error("Số tiền thực tế phải là số không âm.");
      return;
    }
    if (!confirmChecked) {
      toast.error("Vui lòng xác nhận thông tin trước khi gửi.");
      return;
    }

    const { mode, item } = actionModal;
    setBusyId(item.id);
    try {
      const evidence = evidenceInput.trim() || undefined;
      const note = noteInput.trim() || undefined;
      const updated =
        mode === "collect"
          ? await distributorService.collectCod(item.id, Math.round(parsedAmount), evidence, note)
          : await distributorService.handOverCod(item.id, Math.round(parsedAmount), evidence, note);
      setCods((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(
        mode === "collect"
          ? `Đã ghi nhận thu ${vnd(updated.collectedAmount)} cho phiếu COD #${item.id}.`
          : `Đã nộp bàn giao ${vnd(updated.handedOverAmount)} cho phiếu COD #${item.id}.`
      );
      setActionModal(null);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  }

  const parsedModalAmount = Number(amountInput);
  const modalAmountValid = amountInput.trim() !== "" && Number.isFinite(parsedModalAmount) && parsedModalAmount >= 0;
  const projectedDiscrepancy =
    actionModal && modalAmountValid ? actionModal.item.expectedAmount - Math.round(parsedModalAmount) : 0;

  return (
    <div className="space-y-6">
      <DistributorPageHeader
        title="Đối Soát COD & Sự Cố Chuỗi Lạnh"
        description="Theo dõi thu hộ COD theo từng chuyến/đơn và xử lý các sự cố giao thiếu/hư hỏng."
        icon={ShieldAlert}
        actions={
          <button
            type="button"
            onClick={loadAll}
            className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw size={14} /> Làm mới
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex items-center gap-2">
            <Banknote size={17} className="text-emerald-700" />
            <h2 className="font-bold text-sm text-gray-900">Phiếu Đối Soát COD ({cods.length})</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {loading && <p className="p-6 text-xs text-gray-500">Đang tải đối soát COD…</p>}
            {!loading && cods.length === 0 && (
              <p className="p-6 text-xs text-gray-500">Chưa có phiếu đối soát COD nào.</p>
            )}
            {cods.map((cod) => (
              <div key={cod.id} className="p-4 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-gray-900">
                    COD #{cod.id} · Đơn #{cod.orderId} · Chuyến #{cod.shipmentId}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border font-bold text-[10px] ${
                      cod.status === "DISCREPANCY"
                        ? "bg-rose-50 border-rose-200 text-rose-800"
                        : cod.status === "VERIFIED"
                          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                          : "bg-amber-50 border-amber-200 text-amber-900"
                    }`}
                  >
                    {COD_STATUS_LABELS[cod.status] ?? cod.status}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-2.5 text-[11px]">
                  <div>
                    <span className="text-gray-400 block">Phải thu</span>
                    <strong className="text-gray-900">{vnd(cod.expectedAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-gray-400 block">Đã thu</span>
                    <strong className="text-emerald-700">{vnd(cod.collectedAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-gray-400 block">Chênh lệch</span>
                    <strong className={cod.discrepancyAmount !== 0 ? "text-rose-700" : "text-gray-900"}>
                      {vnd(cod.discrepancyAmount)}
                    </strong>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {cod.status === "PENDING_COLLECTION" && (
                    <button
                      type="button"
                      disabled={busyId === cod.id}
                      onClick={() => openActionModal("collect", cod)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-60"
                    >
                      Thu tiền COD…
                    </button>
                  )}
                  {(cod.status === "PENDING_COLLECTION" || cod.status === "COLLECTED") && (
                    <button
                      type="button"
                      disabled={busyId === cod.id}
                      onClick={() => openActionModal("handOver", cod)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold disabled:opacity-60"
                    >
                      Nộp tiền bàn giao…
                    </button>
                  )}
                  {cod.status === "VERIFIED" && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                      <CheckCircle2 size={13} /> Đã duyệt bởi {cod.verifiedBy || "Admin"}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex items-center gap-2">
            <AlertTriangle size={17} className="text-rose-600" />
            <h2 className="font-bold text-sm text-gray-900">Sự Cố Chuỗi Lạnh &amp; Hoàn Trả ({incidents.length})</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {loading && <p className="p-6 text-xs text-gray-500">Đang tải danh sách sự cố…</p>}
            {!loading && incidents.length === 0 && (
              <p className="p-6 text-xs text-gray-500">Chưa có sự cố chuỗi lạnh nào.</p>
            )}
            {incidents.map((inc) => (
              <div key={inc.id} className="p-4 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-rose-800">
                    {inc.incidentCode} ({inc.incidentType})
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 font-bold text-[10px]">
                    {INCIDENT_STATUS_LABELS[inc.status] ?? inc.status}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600">
                  Lô: <strong className="font-mono text-gray-900">{inc.lotCode || "—"}</strong> · Đơn #{inc.orderId} ·
                  ShipmentItem #{inc.shipmentItemId}
                </p>
                {inc.issueNote && (
                  <p className="rounded-lg bg-rose-50/70 border border-rose-100 px-2.5 py-1.5 text-[11px] text-rose-900">
                    {inc.issueNote}
                  </p>
                )}
                {inc.decision && (
                  <p className="text-[11px] text-emerald-800 font-semibold">
                    Quyết định Admin/QA: {inc.decision}
                    {inc.refundAmount ? ` · Hoàn/Giảm COD: ${vnd(inc.refundAmount)}` : ""}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {actionModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={submitActionModal}
            className="w-full max-w-md rounded-2xl bg-white border border-gray-200 shadow-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-bold text-sm text-gray-900">
                  {actionModal.mode === "collect" ? "Ghi nhận thu tiền COD" : "Nộp tiền bàn giao Admin"}
                </h3>
                <p className="text-[11px] text-gray-500">
                  Phiếu COD #{actionModal.item.id} · Đơn #{actionModal.item.orderId} · Phải thu{" "}
                  <strong>{vnd(actionModal.item.expectedAmount)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                aria-label="Đóng"
              >
                <X size={16} />
              </button>
            </div>

            <label className="block space-y-1">
              <span className="font-bold text-gray-700">
                {actionModal.mode === "collect" ? "Số tiền thực thu (VND) *" : "Số tiền bàn giao (VND) *"}
              </span>
              <input
                type="number"
                min={0}
                step={1}
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>

            {modalAmountValid && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] ${
                  projectedDiscrepancy !== 0
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-emerald-50 border-emerald-200 text-emerald-800"
                }`}
              >
                Chênh lệch dự kiến: <strong>{vnd(projectedDiscrepancy)}</strong>
                {actionModal.mode === "handOver" && projectedDiscrepancy !== 0 && (
                  <span> · Phiếu sẽ chuyển trạng thái Chênh lệch (DISCREPANCY).</span>
                )}
              </div>
            )}

            <label className="block space-y-1">
              <span className="font-bold text-gray-700">Minh chứng / Mã chứng từ (URL hoặc mã biên lai)</span>
              <input
                type="text"
                value={evidenceInput}
                onChange={(e) => setEvidenceInput(e.target.value)}
                placeholder="Ví dụ: https://... hoặc BL-2026-001"
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-gray-700">Ghi chú đối soát</span>
              <textarea
                rows={2}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Ghi rõ lý do nếu thu thiếu hoặc chênh lệch..."
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>

            <label className="flex items-start gap-2 rounded-xl bg-gray-50 border border-gray-200 p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                className="mt-0.5 rounded border-gray-300"
              />
              <span className="text-[11px] text-gray-700">
                Tôi xác nhận số tiền{" "}
                <strong>{modalAmountValid ? vnd(Math.round(parsedModalAmount)) : "—"}</strong> và thông tin đối soát là
                chính xác.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busyId === actionModal.item.id || !modalAmountValid || !confirmChecked}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {busyId === actionModal.item.id ? "Đang lưu..." : "Xác nhận gửi"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
