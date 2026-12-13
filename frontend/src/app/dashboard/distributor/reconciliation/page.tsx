"use client";

import { AlertTriangle, Banknote, CheckCircle2, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DistributorPageHeader } from "@/components/distributor/distributor-ui";
import { getApiErrorMessage } from "@/lib/api";
import {
  distributorService,
  type CodReconciliationItem,
  type ColdChainIncidentItem,
} from "@/services/distributor.service";
import { toast } from "@/stores/toast-store";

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

  async function handleCollect(item: CodReconciliationItem) {
    setBusyId(item.id);
    try {
      const updated = await distributorService.collectCod(item.id, item.expectedAmount, undefined, "Đã thu tiền COD");
      setCods((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(`Đã ghi nhận thu ${vnd(updated.collectedAmount)} cho phiếu COD #${item.id}.`);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  }

  async function handleHandOver(item: CodReconciliationItem) {
    setBusyId(item.id);
    try {
      const amount = item.collectedAmount > 0 ? item.collectedAmount : item.expectedAmount;
      const updated = await distributorService.handOverCod(item.id, amount, undefined, "Đã nộp tiền bàn giao");
      setCods((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(`Đã nộp bàn giao ${vnd(updated.handedOverAmount)} cho phiếu COD #${item.id}.`);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  }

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
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[10px]">
                    {cod.status}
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
                      onClick={() => handleCollect(cod)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-60"
                    >
                      Xác nhận đã thu COD
                    </button>
                  )}
                  {(cod.status === "PENDING_COLLECTION" || cod.status === "COLLECTED") && (
                    <button
                      type="button"
                      disabled={busyId === cod.id}
                      onClick={() => handleHandOver(cod)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold disabled:opacity-60"
                    >
                      Nộp tiền bàn giao Admin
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
                    {inc.status}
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
    </div>
  );
}
