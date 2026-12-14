"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  FileClock,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  Package,
  PackageCheck,
  RotateCcw,
  Search,
  Thermometer,
  Trash2,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { getApiErrorMessage, resolveBackendUrl } from "@/lib/api";
import { warehouseService } from "@/services/warehouse.service";
import { toast } from "@/stores/toast-store";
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
  PendingWarehouseOrder,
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
  pendingOrders?: PendingWarehouseOrder[];
  warehouseNamesById?: Map<string, string>;
  accessibleWarehouses?: { id: string; name: string }[];
  onSwitchWarehouse?: (warehouseId: string) => void;
  onCreateDocument: (type: DocumentType) => void;
  onReceiveLot?: (lotId: string) => void;
  onPrepareOrder?: (orderId: number, orderCode: string) => Promise<boolean>;
  onPackOrder?: (reservationId: string, orderCode: string) => Promise<boolean>;
  onShipOrder?: (
    documentId: string,
    orderCode: string,
    shipmentCode?: string | null
  ) => Promise<boolean>;
  onResolveDefectReport?: (
    lotCode: string,
    note: string,
    evidenceUrl?: string,
    faultParty?: string,
    resolutionAction?: string
  ) => Promise<boolean>;
  onReceiveTransfer: (doc: WarehouseDocument) => void;
  onOpenDocument: (doc: WarehouseDocument) => void;
  onJumpOrders: () => void;
  onJumpAlerts: () => void;
  onJumpDrafts: () => void;
}

function formatVnd(value?: number | null) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value ?? 0);
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function orderStatusBadge(status?: string | null) {
  const s = (status || "").toUpperCase();
  if (s === "PAID") {
    return { label: "Đã thanh toán", cls: "border-sky-200 bg-sky-50 text-sky-700" };
  }
  if (s === "SHIPPING") {
    return { label: "Đang giao", cls: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  if (s === "CONFIRMED" || s === "PROCESSING" || s === "PENDING") {
    return { label: "Chờ giao", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  return { label: s || "Mở", cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]" };
}

function prepStatusLabel(prepStatus: string, warehouses?: string | null) {
  const suffix = warehouses ? ` · ${warehouses}` : "";
  switch (prepStatus) {
    case "RESERVED":
      return {
        stage: 1,
        shortLabel: "Đang chuẩn bị hàng",
        text: `Đang chuẩn bị hàng${suffix}`,
        badgeCls: "border-amber-200 bg-amber-50 text-amber-800",
        cls: "text-amber-800",
      };
    case "PARTIALLY_DISPATCHED":
      return {
        stage: 2,
        shortLabel: "Đang đóng hàng",
        text: `Đang đóng hàng (một phần)${suffix}`,
        badgeCls: "border-sky-200 bg-sky-50 text-sky-800",
        cls: "text-sky-800",
      };
    case "DISPATCHED":
      return {
        stage: 2,
        shortLabel: "Đang đóng hàng",
        text: `Đang đóng hàng${suffix}`,
        badgeCls: "border-sky-200 bg-sky-50 text-sky-800",
        cls: "text-sky-800",
      };
    case "HANDED_OVER":
      return {
        stage: 3,
        shortLabel: "Đang chuyển đi",
        text: `Đang chuyển đi${suffix}`,
        badgeCls: "border-emerald-200 bg-emerald-50 text-[#166534]",
        cls: "text-[#166534]",
      };
    default:
      return {
        stage: 0,
        shortLabel: "Chờ chuẩn bị",
        text: "Chờ chuẩn bị hàng",
        badgeCls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]",
        cls: "text-[#576B60]",
      };
  }
}

const FULFILLMENT_STEPS = [
  "Chờ chuẩn bị",
  "Đang chuẩn bị",
  "Đang đóng hàng",
  "Đang chuyển đi",
] as const;

function inboundShipmentLabel(status?: string | null) {
  const s = (status || "").toUpperCase();
  if (s === "DELIVERED") {
    return { label: "Đã giao - chờ nhập", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" };
  }
  if (s === "IN_TRANSIT") {
    return { label: "Đang vận chuyển", cls: "border-sky-200 bg-sky-50 text-sky-800" };
  }
  return { label: "Sẵn sàng nhập", cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]" };
}

interface ShipmentPreview {
  shipmentCode: string;
  direction: "INBOUND" | "OUTBOUND";
  statusLabel: string;
  driverName?: string | null;
  driverPhone?: string | null;
  vehicleNumber?: string | null;
  temperatureC?: number | null;
  origin?: string | null;
  destination?: string | null;
  lotCode?: string | null;
  orderCodes?: string | null;
  productSummary?: string | null;
}

type QueueTab = "orders" | "inbound" | "pickup" | "defects";

function stockAvailabilityBadge(avail?: string | null) {
  if (avail === "FULL") {
    return {
      label: "Kho này đủ hàng",
      cls: "border-emerald-200 bg-emerald-50 text-[#166534]",
    };
  }
  if (avail === "PARTIAL") {
    return {
      label: "Kho này có một phần",
      cls: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "Kho này chưa có tồn",
    cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]",
  };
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
  pendingOrders = [],
  warehouseNamesById,
  accessibleWarehouses = [],
  onSwitchWarehouse,
  onCreateDocument,
  onReceiveLot,
  onPrepareOrder,
  onPackOrder,
  onShipOrder,
  onResolveDefectReport,
  onReceiveTransfer,
  onOpenDocument,
  onJumpOrders,
  onJumpAlerts,
  onJumpDrafts,
}: Props) {
  const [resolvingCode, setResolvingCode] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [resolveFaultParty, setResolveFaultParty] = useState("Lỗi vận chuyển đường dài");
  const [resolveAction, setResolveAction] = useState("Khấu trừ phần hàng lỗi theo biên bản");
  const [resolveEvidenceUrl, setResolveEvidenceUrl] = useState("");
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [submittingResolve, setSubmittingResolve] = useState(false);
  const [evidenceLightbox, setEvidenceLightbox] = useState<{
    lotCode: string;
    productName: string;
    url: string;
  } | null>(null);
  const [orderQuery, setOrderQuery] = useState("");
  const [orderFilter, setOrderFilter] = useState<
    "ALL" | "THIS_WAREHOUSE" | "IN_STOCK" | "NOT_PREPARED" | "PREPARING" | "PACKING" | "SHIPPING_OUT"
  >("ALL");

  const findAccessibleWarehouseByNames = (namesCsv?: string | null) => {
    if (!namesCsv || !accessibleWarehouses.length) return null;
    const parts = namesCsv
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    for (const part of parts) {
      const match = accessibleWarehouses.find(
        (w) => w.id !== warehouseId && w.name.trim().toLowerCase() === part
      );
      if (match) return match;
    }
    return null;
  };
  const [busyOrderCode, setBusyOrderCode] = useState<string | null>(null);
  const [selectedQueueTab, setSelectedQueueTab] = useState<QueueTab | null>(null);
  const [shipmentPreview, setShipmentPreview] = useState<ShipmentPreview | null>(null);

  const availableTabs = useMemo(() => {
    const list: { key: QueueTab; label: string; count: number; tone: string }[] = [];
    if (incomingLots.length > 0) {
      list.push({
        key: "inbound",
        label: "Lô nhập đến",
        count: incomingLots.length,
        tone: "bg-emerald-100 text-[#166534]",
      });
    }
    if (pendingOrders.length > 0) {
      list.push({
        key: "orders",
        label: "Đơn chờ chuẩn bị",
        count: pendingOrders.length,
        tone: "bg-amber-100 text-amber-900",
      });
    }
    if (pickupShipments.length > 0) {
      list.push({
        key: "pickup",
        label: "Chuyến sắp lấy",
        count: pickupShipments.length,
        tone: "bg-sky-100 text-sky-900",
      });
    }
    if (defectReports.length > 0) {
      const disputedCount = defectReports.filter((d) => d.defectAckStatus === "DISPUTED").length;
      list.push({
        key: "defects",
        label: "Đối soát lỗi",
        count: defectReports.length,
        tone: disputedCount > 0 ? "bg-rose-600 text-white" : "bg-rose-100 text-rose-800",
      });
    }
    return list;
  }, [incomingLots.length, pendingOrders.length, pickupShipments.length, defectReports]);

  const activeQueueTab: QueueTab | null = useMemo(() => {
    if (availableTabs.length === 0) return null;
    if (selectedQueueTab && availableTabs.some((t) => t.key === selectedQueueTab)) {
      return selectedQueueTab;
    }
    return availableTabs[0].key;
  }, [availableTabs, selectedQueueTab]);

  const filteredPendingOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return pendingOrders.filter((o) => {
      const matchFilter =
        orderFilter === "ALL" ||
        (orderFilter === "THIS_WAREHOUSE" &&
          (o.hasReservationInThisWarehouse ||
            !!o.packingDocumentId ||
            (o.preparationStatus === "NOT_PREPARED" && o.stockAvailabilityHere !== "NONE"))) ||
        (orderFilter === "IN_STOCK" &&
          (o.stockAvailabilityHere === "FULL" || o.stockAvailabilityHere === "PARTIAL")) ||
        (orderFilter === "NOT_PREPARED" && o.preparationStatus === "NOT_PREPARED") ||
        (orderFilter === "PREPARING" && o.preparationStatus === "RESERVED") ||
        (orderFilter === "PACKING" &&
          (o.preparationStatus === "DISPATCHED" ||
            o.preparationStatus === "PARTIALLY_DISPATCHED")) ||
        (orderFilter === "SHIPPING_OUT" && o.preparationStatus === "HANDED_OVER");
      const matchQuery =
        !q ||
        o.orderCode.toLowerCase().includes(q) ||
        (o.lotCode || "").toLowerCase().includes(q) ||
        o.receiverName.toLowerCase().includes(q) ||
        o.productSummary.toLowerCase().includes(q) ||
        (o.shipmentCode || "").toLowerCase().includes(q);
      return matchFilter && matchQuery;
    });
  }, [pendingOrders, orderQuery, orderFilter]);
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
    <section className="space-y-4 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
        <h2 className="text-sm font-bold text-[#16261E]">
          Hàng đợi vận hành
        </h2>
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
              Xuất hủy
            </Button>
          </div>
        )}
      </div>

      {availableTabs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#EFECE4] bg-[#FBF9F5] p-1.5">
          {availableTabs.map((item) => {
            const active = activeQueueTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSelectedQueueTab(item.key)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-white text-[#16261E] shadow-2xs ring-1 ring-[#E4DFD5]"
                    : "text-[#576B60] hover:text-[#16261E]"
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${item.tone}`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeQueueTab === "inbound" && incomingLots.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-emerald-200/90 bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/50 px-4 py-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                <PackageCheck size={15} className="text-[#166534]" />
                <span>
                  Lô nông trại &amp; chuyến xe nhập về{" "}
                  <strong>{warehouseName || "kho này"}</strong> ({incomingLots.length})
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#576B60]">
                Bấm mã chuyến để xem chi tiết hành trình xe lạnh, tài xế và sản lượng còn cần tiếp nhận.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                  <th className="px-3 py-2.5">Mã lô / Chuyến xe</th>
                  <th className="px-3 py-2.5">Nông trại &amp; Tài xế</th>
                  <th className="px-3 py-2.5">Nông sản &amp; Khối lượng</th>
                  <th className="px-3 py-2.5">Nhiệt độ</th>
                  <th className="px-3 py-2.5">Trạng thái</th>
                  <th className="px-3 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {incomingLots.slice(0, 10).map((lot) => {
                  const routedHere = lot.targetWarehouseId === warehouseId;
                  const shipBadge = inboundShipmentLabel(lot.shipmentStatus);
                  const receivedKg = lot.receivedKg ?? 0;
                  const remainingKg = lot.remainingReceivableKg ?? lot.initialQuantity;
                  return (
                    <tr key={lot.id} className="hover:bg-[#FBF9F5]">
                      <td className="px-3 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="whitespace-nowrap font-mono font-bold text-[#16261E]">
                            {lot.lotCode}
                          </span>
                          {routedHere && (
                            <span className="whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-[#166534]">
                              Đích danh
                            </span>
                          )}
                        </div>
                        {lot.shipmentCode ? (
                          <button
                            type="button"
                            onClick={() =>
                              setShipmentPreview({
                                shipmentCode: lot.shipmentCode!,
                                direction: "INBOUND",
                                statusLabel: shipBadge.label,
                                driverName: lot.shipmentDriverName,
                                vehicleNumber: lot.shipmentVehicleNumber,
                                temperatureC: lot.shipmentTemperatureC,
                                origin: lot.farmName || "Nông trại liên kết",
                                destination:
                                  lot.shipmentDestination ||
                                  lot.targetWarehouseName ||
                                  warehouseName,
                                lotCode: lot.lotCode,
                                productSummary: `${lot.productName || lot.productId} (còn nhận ${quantity(remainingKg)}/${quantity(lot.initialQuantity)} kg)`,
                              })
                            }
                            className="mt-0.5 inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px] font-bold text-amber-800 hover:underline"
                          >
                            <Truck size={11} />
                            {lot.shipmentCode}
                          </button>
                        ) : (
                          <p className="mt-0.5 text-[10px] text-[#576B60]">
                            Chưa gắn mã chuyến
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <p className="font-semibold text-[#16261E]">
                          {lot.farmName || "Nông trại liên kết"}
                        </p>
                        {lot.shipmentDriverName || lot.shipmentVehicleNumber ? (
                          <p className="mt-0.5 text-[11px] text-[#576B60]">
                            {lot.shipmentDriverName || "Tài xế"}
                            {lot.shipmentVehicleNumber ? ` · ${lot.shipmentVehicleNumber}` : ""}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[11px] text-[#576B60]">
                            Đích: {lot.shipmentDestination || lot.targetWarehouseName || warehouseName || "Kho"}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <p className="max-w-[210px] truncate font-semibold text-[#16261E]">
                          {lot.productName || lot.productId}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#576B60]">
                          Còn nhận{" "}
                          <strong className="text-[#166534]">{quantity(remainingKg)} kg</strong>{" "}
                          · Đã nhận {quantity(receivedKg)}/{quantity(lot.initialQuantity)} kg
                        </p>
                      </td>
                      <td className="px-3 py-3 align-top">
                        {lot.shipmentTemperatureC != null ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-800">
                            <Thermometer size={11} />
                            {lot.shipmentTemperatureC}°C
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#576B60]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${shipBadge.cls}`}
                        >
                          {shipBadge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right align-top">
                        {canOperate && onReceiveLot ? (
                          <Button
                            size="sm"
                            disabled={!warehouseActive}
                            className="h-7 whitespace-nowrap px-2.5 text-[11px]"
                            onClick={() => onReceiveLot(lot.id)}
                          >
                            Nhập kho
                          </Button>
                        ) : (
                          <span className="whitespace-nowrap text-[11px] text-[#576B60]">Chỉ xem</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeQueueTab === "pickup" && pickupShipments.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-sky-200/90 bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-100 bg-sky-50/50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-950">
              <Truck size={15} className="text-sky-700" />
              <span>Chuyến xe vận chuyển sắp lấy hàng ({pickupShipments.length})</span>
            </div>
            <Link
              href="/dashboard/distributor/messages"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 hover:underline"
            >
              <MessageCircle size={12} />
              Hộp thư điều phối
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                  <th className="px-3 py-2.5">Mã chuyến</th>
                  <th className="px-3 py-2.5">Tài xế &amp; Xe</th>
                  <th className="px-3 py-2.5">Đơn hàng &amp; Điểm giao</th>
                  <th className="px-3 py-2.5">Nhiệt độ</th>
                  <th className="px-3 py-2.5">Trạng thái</th>
                  <th className="px-3 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {pickupShipments.slice(0, 8).map((s) => (
                  <tr key={s.id} className="hover:bg-[#FBF9F5]">
                    <td className="px-3 py-3 align-top">
                      <button
                        type="button"
                        onClick={() =>
                          setShipmentPreview({
                            shipmentCode: s.shipmentCode,
                            direction: "OUTBOUND",
                            statusLabel: s.handedOver ? "Đã bàn giao" : "Chờ bàn giao",
                            driverName: s.driverName,
                            driverPhone: s.driverPhone,
                            vehicleNumber: s.vehicleNumber,
                            temperatureC: s.temperatureC,
                            origin: s.origin,
                            destination: s.destination,
                            orderCodes: s.orderCodes,
                            productSummary: s.productSummary,
                          })
                        }
                        className="inline-flex items-center gap-1 whitespace-nowrap font-mono font-bold text-amber-800 hover:underline"
                      >
                        <Truck size={11} />
                        {s.shipmentCode}
                      </button>
                      <p className="mt-0.5 text-[10px] text-[#576B60]">{s.productSummary}</p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <p className="font-semibold text-[#16261E]">{s.driverName}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#576B60]">
                        {s.vehicleNumber}
                        {s.driverPhone ? ` · ${s.driverPhone}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      {s.orderCodes && (
                        <p className="font-mono text-[11px] font-semibold text-amber-800">
                          {s.orderCodes}
                        </p>
                      )}
                      <p className="mt-0.5 max-w-[230px] truncate text-[11px] text-[#576B60]">
                        Đích: {s.destination}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      {s.temperatureC != null ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-800">
                          <Thermometer size={11} />
                          {s.temperatureC}°C
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#576B60]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          s.handedOver
                            ? "bg-emerald-100 text-[#166534]"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {s.handedOver ? "Đã bàn giao" : "Chờ bàn giao"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right align-top">
                      {!s.handedOver ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 whitespace-nowrap px-2.5 text-[11px]"
                          onClick={onJumpOrders}
                        >
                          Xuất &amp; Bàn giao
                        </Button>
                      ) : (
                        <span className="whitespace-nowrap text-[11px] font-medium text-[#166534]">
                          Hoàn tất
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeQueueTab === "orders" && pendingOrders.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
          <div className="flex flex-col justify-between gap-3 border-b border-[#EFECE4] px-4 py-3 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-[#16261E]">
                <ClipboardList size={15} className="text-[#166534]" />
                <span>Đơn hàng liên kết cần kho chuẩn bị ({pendingOrders.length})</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#576B60]">
                Xử lý đơn theo 4 bước rõ ràng: <strong>Chờ chuẩn bị → Đang chuẩn bị hàng → Đang đóng hàng → Đang chuyển đi</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#576B60]"
                />
                <input
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  placeholder="Mã đơn, người nhận, mã chuyến…"
                  className="h-8 w-48 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] pl-8 pr-2.5 text-xs outline-none focus:border-[#166534] focus:bg-white"
                />
              </label>
              <select
                value={orderFilter}
                onChange={(e) =>
                  setOrderFilter(
                    e.target.value as
                      | "ALL"
                      | "THIS_WAREHOUSE"
                      | "IN_STOCK"
                      | "NOT_PREPARED"
                      | "PREPARING"
                      | "PACKING"
                      | "SHIPPING_OUT"
                  )
                }
                className="h-8 rounded-xl border border-[#E4DFD5] bg-white px-2.5 text-xs font-medium text-[#16261E] outline-none focus:border-[#166534]"
              >
                <option value="ALL">Tất cả đơn ({pendingOrders.length})</option>
                <option value="THIS_WAREHOUSE">Việc của kho này</option>
                <option value="IN_STOCK">Kho này có hàng</option>
                <option value="NOT_PREPARED">Chờ chuẩn bị</option>
                <option value="PREPARING">Đang chuẩn bị hàng</option>
                <option value="PACKING">Đang đóng hàng</option>
                <option value="SHIPPING_OUT">Đang chuyển đi</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                  <th className="px-3 py-2.5">Mã đơn / Lô</th>
                  <th className="px-3 py-2.5">Người nhận</th>
                  <th className="px-3 py-2.5">Hàng hóa &amp; Tồn kho</th>
                  <th className="px-3 py-2.5">Tổng tiền</th>
                  <th className="px-3 py-2.5">Chuyến xe</th>
                  <th className="px-3 py-2.5">Trạng thái</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {filteredPendingOrders.slice(0, 12).map((order) => {
                  const status = orderStatusBadge(order.status);
                  const prep = prepStatusLabel(
                    order.preparationStatus,
                    order.preparationWarehouses
                  );
                  const availBadge = stockAvailabilityBadge(order.stockAvailabilityHere);
                  const isShipping = (order.status || "").toUpperCase() === "SHIPPING";
                  return (
                    <tr key={order.orderCode} className="hover:bg-[#FBF9F5]">
                      <td className="px-3 py-2.5 align-top">
                        <p className="whitespace-nowrap font-mono font-bold text-amber-900">
                          {order.orderCode}
                        </p>
                        <p className="mt-0.5 whitespace-nowrap text-[11px] text-[#576B60]">
                          Lô: {order.lotCode || "Chưa gán"}
                        </p>
                        <p className="mt-0.5 whitespace-nowrap text-[10px] text-[#576B60]">
                          {formatDateTime(order.createdAt)}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <p className="font-semibold text-[#16261E]">{order.receiverName}</p>
                        <p className="mt-0.5 flex max-w-[185px] items-start gap-1 text-[11px] text-[#576B60]">
                          <MapPin size={12} className="mt-0.5 shrink-0" />
                          <span className="line-clamp-2">{order.receiverAddress}</span>
                        </p>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <p className="max-w-[195px] truncate font-medium text-[#16261E]">
                          {order.productSummary || "—"}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#576B60]">
                          <Package size={12} />
                          {order.itemCount} sản phẩm
                          {order.deliverySlot ? ` · ${order.deliverySlot}` : ""}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span
                            className={`inline-flex whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${availBadge.cls}`}
                          >
                            {availBadge.label}
                          </span>
                          <span className={`text-[10px] font-semibold ${prep.cls}`}>
                            {prep.text}
                          </span>
                        </div>
                        {order.suggestedWarehouses && order.stockAvailabilityHere !== "FULL" && (() => {
                          const targetWh = findAccessibleWarehouseByNames(order.suggestedWarehouses);
                          return (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-sky-800">
                              <span>Gợi ý kho có tồn:</span>
                              {targetWh && onSwitchWarehouse ? (
                                <button
                                  type="button"
                                  onClick={() => onSwitchWarehouse(targetWh.id)}
                                  className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 font-bold text-sky-800 hover:bg-sky-100 hover:underline"
                                >
                                  {targetWh.name} →
                                </button>
                              ) : (
                                <strong className="max-w-[200px] truncate">{order.suggestedWarehouses}</strong>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2.5 align-top whitespace-nowrap font-mono font-bold text-[#16261E]">
                        {formatVnd(order.total)}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {order.shipmentCode ? (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setShipmentPreview({
                                  shipmentCode: order.shipmentCode!,
                                  direction: "OUTBOUND",
                                  statusLabel: order.shipmentStatus || status.label,
                                  driverName: order.shipmentDriverName,
                                  vehicleNumber: order.shipmentVehicleNumber,
                                  temperatureC: order.shipmentTemperatureC,
                                  origin: order.preparationWarehouses || warehouseName,
                                  destination: order.receiverAddress,
                                  orderCodes: order.orderCode,
                                  lotCode: order.lotCode,
                                  productSummary: order.productSummary,
                                })
                              }
                              className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px] font-bold text-amber-800 hover:underline"
                            >
                              <Truck size={11} />
                              {order.shipmentCode}
                            </button>
                            {order.shipmentDriverName && (
                              <p className="mt-0.5 text-[10px] text-[#576B60]">
                                {order.shipmentDriverName}
                                {order.shipmentVehicleNumber
                                  ? ` · ${order.shipmentVehicleNumber}`
                                  : ""}
                              </p>
                            )}
                            {order.shipmentTemperatureC != null && (
                              <span className="mt-0.5 inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-800">
                                <Thermometer size={10} />
                                {order.shipmentTemperatureC}°C
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="whitespace-nowrap text-[11px] text-[#576B60]">
                            Chưa gán chuyến
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${prep.badgeCls}`}
                            >
                              {prep.shortLabel}
                            </span>
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${status.cls}`}
                            >
                              {status.label}
                            </span>
                          </div>
                          <div
                            className="flex items-center gap-1"
                            title={FULFILLMENT_STEPS.join(" → ")}
                          >
                            {FULFILLMENT_STEPS.map((stepLabel, idx) => (
                              <span
                                key={stepLabel}
                                className={`h-1.5 w-5 rounded-full transition ${
                                  idx <= prep.stage
                                    ? prep.stage === 3
                                      ? "bg-[#166534]"
                                      : prep.stage === 2
                                        ? "bg-sky-600"
                                        : prep.stage === 1
                                          ? "bg-amber-500"
                                          : "bg-[#B8B0A0]"
                                    : "bg-[#E4DFD5]"
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right align-top">
                        {order.preparationStatus === "HANDED_OVER" ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#166534]">
                            <CheckCircle2 size={13} />
                            Đang chuyển đi
                          </span>
                        ) : order.packingDocumentId && canOperate && onShipOrder ? (
                          <Button
                            size="sm"
                            disabled={!warehouseActive || busyOrderCode === order.orderCode}
                            className="h-7 whitespace-nowrap bg-sky-700 px-2.5 text-[11px] text-white hover:bg-sky-800"
                            onClick={async () => {
                              setBusyOrderCode(order.orderCode);
                              try {
                                await onShipOrder(
                                  order.packingDocumentId!,
                                  order.orderCode,
                                  order.shipmentCode
                                );
                              } finally {
                                setBusyOrderCode(null);
                              }
                            }}
                          >
                            {busyOrderCode === order.orderCode ? "Đang xử lý…" : "Chuyển đi"}
                          </Button>
                        ) : order.hasReservationInThisWarehouse &&
                          order.activeReservationId &&
                          canOperate &&
                          onPackOrder ? (
                          <Button
                            size="sm"
                            disabled={!warehouseActive || busyOrderCode === order.orderCode}
                            className="h-7 whitespace-nowrap bg-amber-600 px-2.5 text-[11px] text-white hover:bg-amber-700"
                            onClick={async () => {
                              setBusyOrderCode(order.orderCode);
                              try {
                                await onPackOrder(
                                  order.activeReservationId!,
                                  order.orderCode
                                );
                              } finally {
                                setBusyOrderCode(null);
                              }
                            }}
                          >
                            {busyOrderCode === order.orderCode ? "Đang đóng…" : "Đóng hàng"}
                          </Button>
                        ) : order.preparationStatus !== "NOT_PREPARED" &&
                          !order.hasReservationInThisWarehouse &&
                          !order.packingDocumentId ? (() => {
                          const assignedWh = findAccessibleWarehouseByNames(order.preparationWarehouses);
                          return assignedWh && onSwitchWarehouse ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-7 whitespace-nowrap border-sky-200 bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                              title={`Chuyển sang ${assignedWh.name} để xác nhận Đóng hàng / Chuyển đi`}
                              onClick={() => onSwitchWarehouse(assignedWh.id)}
                            >
                              Mở kho xử lý →
                            </Button>
                          ) : (
                            <span
                              title={
                                order.preparationWarehouses
                                  ? `Đơn này đang được xử lý tại ${order.preparationWarehouses}`
                                  : "Đơn đang được xử lý tại kho khác"
                              }
                              className="inline-flex whitespace-nowrap rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2 py-0.5 text-[10px] font-semibold text-[#576B60]"
                            >
                              Kho khác đang xử lý
                            </span>
                          );
                        })() : canOperate &&
                          onPrepareOrder &&
                          !isShipping ? (
                          <Button
                            size="sm"
                            disabled={
                              !warehouseActive ||
                              order.stockAvailabilityHere === "NONE" ||
                              busyOrderCode === order.orderCode
                            }
                            title={
                              order.stockAvailabilityHere === "NONE"
                                ? order.suggestedWarehouses
                                  ? `Kho này chưa có tồn. Kho có hàng: ${order.suggestedWarehouses}`
                                  : "Kho này chưa có tồn cho sản phẩm trong đơn"
                                : "Bắt đầu chuẩn bị hàng ngay cho đơn này"
                            }
                            className="h-7 whitespace-nowrap px-2.5 text-[11px]"
                            onClick={async () => {
                              setBusyOrderCode(order.orderCode);
                              try {
                                await onPrepareOrder(order.id, order.orderCode);
                              } finally {
                                setBusyOrderCode(null);
                              }
                            }}
                          >
                            {busyOrderCode === order.orderCode ? "Đang xử lý…" : "Chuẩn bị hàng"}
                          </Button>
                        ) : (
                          <span className="whitespace-nowrap text-[11px] text-[#576B60]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredPendingOrders.length === 0 && (
            <p className="p-6 text-center text-xs text-[#576B60]">
              Không có đơn hàng nào khớp bộ lọc.
            </p>
          )}
        </div>
      )}

      {activeQueueTab === "defects" && defectReports.length > 0 && (() => {
        const disputedCount = defectReports.filter((r) => r.defectAckStatus === "DISPUTED").length;
        const totalDamagedKg = defectReports.reduce((sum, r) => sum + (r.damagedKg || 0), 0);
        const totalDeclaredKg = defectReports.reduce((sum, r) => sum + (r.declaredKg || 0), 0);
        const avgDefectPct =
          totalDeclaredKg > 0 ? Math.round((totalDamagedKg / totalDeclaredKg) * 1000) / 10 : 0;

        return (
          <div className="overflow-hidden rounded-2xl border border-rose-200/90 bg-white shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-100 bg-rose-50/55 px-4 py-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-rose-950">
                  <MessageSquareWarning size={15} className="text-rose-600" />
                  <span>Biên bản đối soát hàng lỗi &amp; tranh chấp ({defectReports.length} lô)</span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#576B60]">
                  Theo dõi tỷ lệ hư hỏng KCS, đính kèm ảnh hiện trường, quy trách nhiệm và chốt phương án xử lý 2 chiều với Nông trại.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {disputedCount > 0 && (
                  <span className="rounded-full bg-rose-600 px-2.5 py-1 font-bold text-white">
                    {disputedCount} lô đang khiếu nại
                  </span>
                )}
                <span className="rounded-full border border-rose-200 bg-white px-2.5 py-1 font-mono font-semibold text-rose-800">
                  Tổng lỗi: {quantity(totalDamagedKg)} kg ({avgDefectPct}%)
                </span>
              </div>
            </div>

            <div className="space-y-3 p-4">
              {defectReports.slice(0, 8).map((report) => {
                const isDisputed = report.defectAckStatus === "DISPUTED";
                const isConfirmed = report.defectAckStatus === "CONFIRMED";
                const isResolved = report.defectAckStatus === "RESOLVED";
                const isPending = !isDisputed && !isConfirmed && !isResolved;
                const badgeClass = isDisputed
                  ? "bg-rose-600 text-white"
                  : isConfirmed
                    ? "bg-emerald-100 text-[#166534]"
                    : isResolved
                      ? "bg-sky-100 text-sky-900"
                      : "bg-amber-100 text-amber-900";
                const badgeLabel = isDisputed
                  ? "Nông trại khiếu nại"
                  : isConfirmed
                    ? "Nông trại đã xác nhận"
                    : isResolved
                      ? "Đã chốt đối soát"
                      : "Chờ nông trại phản hồi";

                const declared = Math.max(0.001, report.declaredKg || report.receivedGoodKg + report.damagedKg);
                const goodPct = Math.min(100, Math.max(0, Math.round((report.receivedGoodKg / declared) * 100)));
                const defectPct = Math.min(100, Math.max(0, Math.round((report.damagedKg / declared) * 1000) / 10));
                const highDefect = defectPct >= 10;
                const canOpenResolve = canOperate && onResolveDefectReport && (isDisputed || isPending);

                return (
                  <div
                    key={report.lotCode}
                    className={`rounded-2xl border bg-[#FBF9F5]/60 p-4 text-xs transition ${
                      isDisputed ? "border-rose-300 ring-1 ring-rose-100" : "border-[#E4DFD5]"
                    }`}
                  >
                    {/* Header Row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/traceability?code=${encodeURIComponent(report.lotCode)}`}
                            className="inline-flex items-center gap-1 font-mono text-sm font-bold text-[#166534] hover:underline"
                            title="Mở lịch sử truy xuất QR lô này"
                          >
                            {report.lotCode}
                            <ExternalLink size={12} />
                          </Link>
                          <span className="font-bold text-[#16261E]">{report.productName}</span>
                          <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                            {badgeLabel}
                          </span>
                          {highDefect && (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              <AlertTriangle size={11} />
                              Hư hỏng cao ({defectPct}%)
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#576B60]">
                          Nguồn gốc: <strong className="text-[#16261E]">{report.farmName || "Nông trại liên kết"}</strong>
                        </p>
                      </div>

                      {canOpenResolve && resolvingCode !== report.lotCode && (
                        <Button
                          size="sm"
                          className={`h-8 shrink-0 whitespace-nowrap px-3 text-xs ${
                            isDisputed
                              ? "bg-rose-600 text-white hover:bg-rose-700"
                              : "bg-[#166534] text-white hover:bg-[#14532D]"
                          }`}
                          onClick={() => {
                            setResolvingCode(report.lotCode);
                            setResolveNote("");
                            setResolveFaultParty("Lỗi vận chuyển đường dài");
                            setResolveAction("Khấu trừ phần hàng lỗi theo biên bản");
                            setResolveEvidenceUrl(report.defectEvidenceUrl || "");
                          }}
                        >
                          <CheckCircle2 size={13} />
                          {isDisputed ? "Gửi bằng chứng & chốt" : "Bổ sung ảnh / Chốt"}
                        </Button>
                      )}
                    </div>

                    {/* Visual Yield Bar + Evidence Box */}
                    <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_210px]">
                      <div className="space-y-3 rounded-xl border border-[#E4DFD5] bg-white p-3">
                        {/* Dual bar */}
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#166534]">
                              Đạt chuẩn: <strong className="font-mono">{quantity(report.receivedGoodKg)} kg</strong> ({goodPct}%)
                            </span>
                            <span className="font-semibold text-rose-700">
                              Hàng lỗi: <strong className="font-mono">{quantity(report.damagedKg)} kg</strong> ({defectPct}%)
                            </span>
                            <span className="font-mono text-[#576B60]">
                              Khai báo: <strong>{quantity(report.declaredKg)} kg</strong>
                            </span>
                          </div>
                          <div className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                            <div
                              className="h-full bg-[#166534] transition-all"
                              style={{ width: `${goodPct}%` }}
                            />
                            <div
                              className="h-full bg-rose-500 transition-all"
                              style={{ width: `${Math.max(0, 100 - goodPct)}%` }}
                            />
                          </div>
                        </div>

                        {/* 3-Step Dispute Timeline */}
                        <div className="space-y-2 border-t border-[#EFECE4] pt-2.5 text-[11px]">
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[9px] font-bold text-amber-900">
                              1
                            </span>
                            <div className="min-w-0">
                              <span className="font-semibold text-[#16261E]">Biên bản KCS cửa nhập kho: </span>
                              <span className="text-[#576B60]">
                                {report.defectNote || "Ghi nhận hàng không đạt chuẩn khi kiểm đếm."}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                                isDisputed
                                  ? "bg-rose-600 text-white"
                                  : report.defectAckNote
                                    ? "bg-emerald-100 text-[#166534]"
                                    : "bg-[#EFECE4] text-[#576B60]"
                              }`}
                            >
                              2
                            </span>
                            <div className="min-w-0">
                              <span className={`font-semibold ${isDisputed ? "text-rose-800" : "text-[#16261E]"}`}>
                                Phản hồi từ Nông trại
                                {report.defectAckAt ? ` (${formatDateTime(report.defectAckAt)})` : ""}:{" "}
                              </span>
                              <span className={isDisputed ? "font-medium text-rose-900" : "text-[#576B60]"}>
                                {report.defectAckNote || "Chưa có phản hồi từ Nông trại."}
                              </span>
                            </div>
                          </div>

                          {report.defectResolutionNote && (
                            <div className="flex items-start gap-2">
                              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[9px] font-bold text-white">
                                3
                              </span>
                              <div className="min-w-0">
                                <span className="font-semibold text-sky-900">
                                  Kết luận chốt ({report.defectResolvedBy ?? "Thủ kho"}
                                  {report.defectResolvedAt ? ` · ${formatDateTime(report.defectResolvedAt)}` : ""}):{" "}
                                </span>
                                <span className="text-sky-950">{report.defectResolutionNote}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Evidence Photo Card */}
                      <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-white p-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                          Ảnh bằng chứng hiện trường
                        </p>
                        {report.defectEvidenceUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceLightbox({
                                lotCode: report.lotCode,
                                productName: report.productName,
                                url: resolveBackendUrl(report.defectEvidenceUrl!),
                              })
                            }
                            className="group relative mt-1.5 overflow-hidden rounded-lg border border-rose-200"
                            title="Bấm để phóng to ảnh bằng chứng"
                          >
                            <img
                              src={resolveBackendUrl(report.defectEvidenceUrl)}
                              alt={`Ảnh lỗi ${report.lotCode}`}
                              className="h-24 w-full object-cover transition group-hover:scale-105"
                            />
                            <span className="absolute inset-x-0 bottom-0 bg-[#16261E]/75 py-1 text-center text-[10px] font-semibold text-white">
                              Bấm phóng to ảnh
                            </span>
                          </button>
                        ) : (
                          <div
                            className={`mt-1.5 flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed p-3 text-center ${
                              isDisputed
                                ? "border-rose-300 bg-rose-50/70 text-rose-800"
                                : "border-[#D8D1C4] bg-[#FBF9F5] text-[#576B60]"
                            }`}
                          >
                            <Camera size={18} className="mb-1 opacity-75" />
                            <p className="text-[11px] font-semibold">
                              {isDisputed ? "Thiếu ảnh — Nông trại đang đòi!" : "Chưa có ảnh KCS"}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Structured Resolve Drawer */}
                    {resolvingCode === report.lotCode && onResolveDefectReport && (
                      <div className="mt-3 space-y-3 rounded-xl border border-rose-200 bg-white p-3.5 shadow-2xs">
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <label className="space-y-1 text-[11px]">
                            <span className="font-bold text-[#16261E]">Xác định nguyên nhân / trách nhiệm</span>
                            <select
                              value={resolveFaultParty}
                              onChange={(e) => setResolveFaultParty(e.target.value)}
                              className="h-8 w-full rounded-lg border border-[#D8D1C4] bg-[#FBF9F5] px-2.5 text-xs text-[#16261E] outline-none focus:border-[#166534] focus:bg-white"
                            >
                              <option value="Lỗi vận chuyển đường dài">Lỗi vận chuyển đường dài (xe lạnh)</option>
                              <option value="Lỗi đóng gói / phân loại tại nông trại">Lỗi đóng gói / phân loại tại nông trại</option>
                              <option value="Lỗi kiểm soát nhiệt độ bảo quản">Lỗi kiểm soát nhiệt độ bảo quản</option>
                              <option value="Rủi ro bất khả kháng (chia sẻ 50/50)">Rủi ro bất khả kháng (chia sẻ 50/50)</option>
                            </select>
                          </label>
                          <label className="space-y-1 text-[11px]">
                            <span className="font-bold text-[#16261E]">Phương án xử lý &amp; đối soát</span>
                            <select
                              value={resolveAction}
                              onChange={(e) => setResolveAction(e.target.value)}
                              className="h-8 w-full rounded-lg border border-[#D8D1C4] bg-[#FBF9F5] px-2.5 text-xs text-[#16261E] outline-none focus:border-[#166534] focus:bg-white"
                            >
                              <option value="Khấu trừ phần hàng lỗi theo biên bản">Khấu trừ phần hàng lỗi theo biên bản</option>
                              <option value="Giữ nguyên thanh toán nông trại (quy lỗi vận chuyển)">Giữ nguyên thanh toán nông trại (quy lỗi vận chuyển)</option>
                              <option value="Nông trại bù hàng ở lô kế tiếp">Nông trại bù hàng ở lô kế tiếp</option>
                              <option value="Hoàn trả hàng lỗi về nông trại">Hoàn trả hàng lỗi về nông trại</option>
                            </select>
                          </label>
                        </div>

                        {/* Quick response templates */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase text-[#576B60]">Mẫu nhanh:</span>
                          {[
                            `Đã đính kèm ảnh chụp thực tế ${quantity(report.damagedKg)} kg hàng dập nát tại cửa nhập kho để Nông trại đối chiếu.`,
                            `Xác nhận dập nát phát sinh do khâu vận chuyển, giữ nguyên công nợ cho Nông trại và lập biên bản với đơn vị vận chuyển.`,
                            `Đã kiểm đếm lại cùng thủ kho: nhận đủ ${quantity(report.receivedGoodKg)} kg đạt chuẩn, chốt khấu trừ ${quantity(report.damagedKg)} kg hỏng.`,
                          ].map((tpl, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setResolveNote(tpl)}
                              className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-0.5 text-[11px] font-medium text-[#16261E] transition hover:border-[#166534] hover:bg-emerald-50 hover:text-[#166534]"
                            >
                              {idx === 0 ? "Gửi ảnh đối chiếu" : idx === 1 ? "Quy lỗi vận chuyển" : "Chốt khấu trừ lỗi"}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={resolveNote}
                            onChange={(e) => setResolveNote(e.target.value)}
                            placeholder="Nhập nội dung phản hồi chi tiết gửi Nông trại..."
                            className="h-8 min-w-[240px] flex-1 text-xs"
                          />
                          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/80 px-3 text-[11px] font-semibold text-rose-800 hover:bg-rose-100">
                            <Camera size={13} />
                            <span>
                              {uploadingEvidence
                                ? "Đang tải ảnh…"
                                : resolveEvidenceUrl
                                  ? "Đổi ảnh bằng chứng"
                                  : "Tải ảnh bằng chứng"}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              className="hidden"
                              disabled={uploadingEvidence || submittingResolve}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (!file) return;
                                setUploadingEvidence(true);
                                try {
                                  const uploaded = await warehouseService.uploadDefectEvidence(
                                    warehouseId,
                                    file
                                  );
                                  setResolveEvidenceUrl(uploaded.url);
                                  toast.success("Đã tải ảnh bằng chứng hàng lỗi.");
                                } catch (err) {
                                  toast.error(getApiErrorMessage(err));
                                } finally {
                                  setUploadingEvidence(false);
                                }
                              }}
                            />
                          </label>
                          <Button
                            size="sm"
                            disabled={submittingResolve || uploadingEvidence || !resolveNote.trim()}
                            className="h-8 whitespace-nowrap bg-[#166534] text-xs text-white hover:bg-[#14532D]"
                            onClick={async () => {
                              setSubmittingResolve(true);
                              try {
                                const ok = await onResolveDefectReport(
                                  report.lotCode,
                                  resolveNote.trim(),
                                  resolveEvidenceUrl || undefined,
                                  resolveFaultParty,
                                  resolveAction
                                );
                                if (ok) {
                                  setResolvingCode(null);
                                  setResolveNote("");
                                  setResolveEvidenceUrl("");
                                }
                              } finally {
                                setSubmittingResolve(false);
                              }
                            }}
                          >
                            {submittingResolve ? "Đang gửi..." : "Gửi biên bản chốt"}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="h-8 text-xs"
                            onClick={() => {
                              setResolvingCode(null);
                              setResolveNote("");
                              setResolveEvidenceUrl("");
                            }}
                          >
                            Hủy
                          </Button>
                        </div>

                        {resolveEvidenceUrl && (
                          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-[11px] text-[#166534]">
                            <img
                              src={resolveBackendUrl(resolveEvidenceUrl)}
                              alt="Ảnh bằng chứng mới"
                              className="h-12 w-16 rounded border border-emerald-200 object-cover"
                            />
                            <span>Ảnh bằng chứng đã sẵn sàng và sẽ hiển thị ngay bên trang Nông trại khi bạn bấm Gửi biên bản chốt.</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {/* 1. Orders awaiting pick/handover */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <PackageCheck size={14} className="text-[#166534]" />
                Đơn chờ xuất
              </span>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-xs font-bold text-[#166534]">
                {activeReservations.length}
              </span>
            </div>
            {activeReservations.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#576B60]">
                Không có đơn chờ xuất.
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
            Mở hàng đợi xuất
            <ArrowRight size={12} />
          </button>
        </div>

        {/* 2. Incoming inter-warehouse transfers */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <Truck size={14} className="text-sky-700" />
                Chuyển kho đến
              </span>
              <span className="rounded-full bg-sky-100 px-2 py-0.5 font-mono text-xs font-bold text-sky-900">
                {incomingTransfers.length}
              </span>
            </div>
            {incomingTransfers.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#576B60]">
                Không có chuyến đến.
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
        </div>

        {/* 3. Pending draft documents */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <FileClock size={14} className="text-amber-700" />
                Phiếu nháp
              </span>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-xs font-bold text-amber-900">
                {pendingDrafts.length}
              </span>
            </div>
            {pendingDrafts.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#576B60]">
                Không có phiếu nháp.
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
            Xem phiếu nháp
            <ArrowRight size={12} />
          </button>
        </div>

        {/* 4. Cold-chain & risk alerts */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16261E]">
                <AlertTriangle size={14} className="text-rose-700" />
                Cảnh báo kho
              </span>
              <span
                className={
                  "rounded-full px-2 py-0.5 font-mono text-xs font-bold " +
                  (criticalAlerts.length > 0
                    ? "bg-rose-600 text-white"
                    : openAlerts.length > 0
                    ? "bg-rose-100 text-rose-900"
                    : "bg-emerald-100 text-[#166534]")
                }
              >
                {openAlerts.length}
              </span>
            </div>
            {openAlerts.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#166534]">
                Không có cảnh báo mở.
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
            Xử lý cảnh báo
            <ArrowRight size={12} />
          </button>
        </div>
      </div>

      {shipmentPreview && (
        <Modal
          title={`Chi tiết chuyến xe · ${shipmentPreview.shipmentCode}`}
          onClose={() => setShipmentPreview(null)}
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono font-bold text-amber-900">
                {shipmentPreview.shipmentCode}
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-[#166534]">
                {shipmentPreview.direction === "INBOUND"
                  ? "Chiều nhập nông trại → kho"
                  : "Chiều xuất kho → giao khách"}
              </span>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-semibold text-sky-900">
                {shipmentPreview.statusLabel}
              </span>
              {shipmentPreview.temperatureC != null && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 font-mono font-bold text-sky-900">
                  <Thermometer size={11} />
                  {shipmentPreview.temperatureC}°C
                </span>
              )}
            </div>

            <div className="grid gap-2.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-bold uppercase text-[#576B60]">Tài xế &amp; Xe lạnh</p>
                <p className="mt-0.5 font-semibold text-[#16261E]">
                  {shipmentPreview.driverName || "Chưa gán tài xế"}
                </p>
                <p className="font-mono text-[11px] text-[#576B60]">
                  {shipmentPreview.vehicleNumber || "—"}
                  {shipmentPreview.driverPhone ? ` · ${shipmentPreview.driverPhone}` : ""}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-[#576B60]">Tuyến vận chuyển</p>
                <p className="mt-0.5 text-[#16261E]">
                  <strong>Đi:</strong> {shipmentPreview.origin || "—"}
                </p>
                <p className="text-[#16261E]">
                  <strong>Đến:</strong> {shipmentPreview.destination || "—"}
                </p>
              </div>
              {shipmentPreview.lotCode && (
                <div>
                  <p className="text-[10px] font-bold uppercase text-[#576B60]">Mã lô hàng</p>
                  <p className="mt-0.5 font-mono font-bold text-[#16261E]">
                    {shipmentPreview.lotCode}
                  </p>
                </div>
              )}
              {shipmentPreview.orderCodes && (
                <div>
                  <p className="text-[10px] font-bold uppercase text-[#576B60]">Mã đơn hàng</p>
                  <p className="mt-0.5 font-mono font-bold text-amber-900">
                    {shipmentPreview.orderCodes}
                  </p>
                </div>
              )}
              {shipmentPreview.productSummary && (
                <div className="sm:col-span-2">
                  <p className="text-[10px] font-bold uppercase text-[#576B60]">Hàng hóa</p>
                  <p className="mt-0.5 font-medium text-[#16261E]">
                    {shipmentPreview.productSummary}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {shipmentPreview.lotCode && (
                <Link
                  href={`/traceability?code=${encodeURIComponent(shipmentPreview.lotCode)}`}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#166534] hover:bg-emerald-100"
                >
                  <ExternalLink size={12} />
                  Truy xuất QR lô
                </Link>
              )}
              <Link
                href="/dashboard/distributor/messages"
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
              >
                <MessageCircle size={12} />
                Hộp thư điều phối
              </Link>
              <Button size="sm" variant="secondary" onClick={() => setShipmentPreview(null)}>
                Đóng
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {evidenceLightbox && (
        <Modal
          title={`Ảnh bằng chứng KCS · ${evidenceLightbox.lotCode}`}
          onClose={() => setEvidenceLightbox(null)}
        >
          <div className="space-y-3 text-xs">
            <p className="font-semibold text-[#16261E]">{evidenceLightbox.productName}</p>
            <div className="overflow-hidden rounded-xl border border-[#E4DFD5] bg-[#FBF9F5]">
              <img
                src={evidenceLightbox.url}
                alt={`Bằng chứng hàng lỗi ${evidenceLightbox.lotCode}`}
                className="max-h-[60vh] w-full object-contain"
              />
            </div>
            <div className="flex justify-end gap-2">
              <a
                href={evidenceLightbox.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFD5] bg-white px-3 py-1.5 text-xs font-semibold text-[#16261E] hover:bg-[#F4F1EA]"
              >
                <ExternalLink size={12} />
                Mở tab gốc
              </a>
              <Button size="sm" variant="secondary" onClick={() => setEvidenceLightbox(null)}>
                Đóng
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
