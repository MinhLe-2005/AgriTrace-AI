"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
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
  onCreateDocument: (type: DocumentType) => void;
  onReceiveLot?: (lotId: string) => void;
  onReserveOrder?: (orderCode: string) => void;
  onResolveDefectReport?: (lotCode: string, note: string) => Promise<boolean>;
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
  const suffix = warehouses ? ` [${warehouses}]` : "";
  switch (prepStatus) {
    case "RESERVED":
      return {
        text: `Kho đã giữ hàng${suffix}`,
        cls: "text-emerald-800",
      };
    case "PARTIALLY_DISPATCHED":
      return {
        text: `Đang xuất từng phần${suffix}`,
        cls: "text-amber-800",
      };
    case "DISPATCHED":
      return {
        text: `Đã xuất kho${suffix}`,
        cls: "text-sky-800",
      };
    case "HANDED_OVER":
      return {
        text: `Đã bàn giao vận chuyển${suffix}`,
        cls: "text-emerald-700",
      };
    default:
      return {
        text: "Chờ Kho chuẩn bị hàng",
        cls: "text-amber-800",
      };
  }
}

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
  onCreateDocument,
  onReceiveLot,
  onReserveOrder,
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
  const [orderQuery, setOrderQuery] = useState("");
  const [orderFilter, setOrderFilter] = useState<"ALL" | "UNPREPARED" | "PREPARED" | "SHIPPING">("ALL");

  const filteredPendingOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return pendingOrders.filter((o) => {
      const matchFilter =
        orderFilter === "ALL" ||
        (orderFilter === "UNPREPARED" && o.preparationStatus === "NOT_PREPARED") ||
        (orderFilter === "PREPARED" && o.preparationStatus !== "NOT_PREPARED") ||
        (orderFilter === "SHIPPING" && (o.status || "").toUpperCase() === "SHIPPING");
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

      {incomingLots.length > 0 && (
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
                Đồng bộ trực tiếp với chuyến vận chuyển chuỗi lạnh và sản lượng còn cần tiếp nhận.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                  <th className="px-4 py-2.5">Mã lô / Chuyến xe</th>
                  <th className="px-4 py-2.5">Nông trại &amp; Tài xế</th>
                  <th className="px-4 py-2.5">Nông sản &amp; Khối lượng</th>
                  <th className="px-4 py-2.5">Nhiệt độ</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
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
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-[#16261E]">
                            {lot.lotCode}
                          </span>
                          {routedHere && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-[#166534]">
                              Đích danh
                            </span>
                          )}
                        </div>
                        {lot.shipmentCode ? (
                          <p className="mt-0.5 font-mono text-[11px] font-bold text-amber-800">
                            {lot.shipmentCode}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[10px] text-[#576B60]">
                            Chưa gắn mã chuyến
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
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
                      <td className="px-4 py-3 align-top">
                        <p className="max-w-[220px] truncate font-semibold text-[#16261E]">
                          {lot.productName || lot.productId}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#576B60]">
                          Còn nhận{" "}
                          <strong className="text-[#166534]">{quantity(remainingKg)} kg</strong>{" "}
                          · Đã nhận {quantity(receivedKg)}/{quantity(lot.initialQuantity)} kg
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        {lot.shipmentTemperatureC != null ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-800">
                            <Thermometer size={11} />
                            {lot.shipmentTemperatureC}°C
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#576B60]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${shipBadge.cls}`}
                        >
                          {shipBadge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        {canOperate && onReceiveLot ? (
                          <Button
                            size="sm"
                            disabled={!warehouseActive}
                            className="h-7 px-2.5 text-[11px]"
                            onClick={() => onReceiveLot(lot.id)}
                          >
                            Nhập kho
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#576B60]">Chỉ xem</span>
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

      {pickupShipments.length > 0 && (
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
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                  <th className="px-4 py-2.5">Mã chuyến</th>
                  <th className="px-4 py-2.5">Tài xế &amp; Xe</th>
                  <th className="px-4 py-2.5">Đơn hàng &amp; Điểm giao</th>
                  <th className="px-4 py-2.5">Nhiệt độ</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {pickupShipments.slice(0, 8).map((s) => (
                  <tr key={s.id} className="hover:bg-[#FBF9F5]">
                    <td className="px-4 py-3 align-top">
                      <span className="font-mono font-bold text-[#16261E]">{s.shipmentCode}</span>
                      <p className="mt-0.5 text-[10px] text-[#576B60]">{s.productSummary}</p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-[#16261E]">{s.driverName}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#576B60]">
                        {s.vehicleNumber}
                        {s.driverPhone ? ` · ${s.driverPhone}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {s.orderCodes && (
                        <p className="font-mono text-[11px] font-semibold text-amber-800">
                          {s.orderCodes}
                        </p>
                      )}
                      <p className="mt-0.5 max-w-[240px] truncate text-[11px] text-[#576B60]">
                        Đích: {s.destination}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {s.temperatureC != null ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-800">
                          <Thermometer size={11} />
                          {s.temperatureC}°C
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#576B60]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          s.handedOver
                            ? "bg-emerald-100 text-[#166534]"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {s.handedOver ? "Đã bàn giao" : "Chờ bàn giao"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      {!s.handedOver ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 px-2.5 text-[11px]"
                          onClick={onJumpOrders}
                        >
                          Xuất &amp; Bàn giao
                        </Button>
                      ) : (
                        <span className="text-[11px] font-medium text-[#166534]">Hoàn tất</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pendingOrders.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
          <div className="flex flex-col justify-between gap-3 border-b border-[#EFECE4] px-4 py-3 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-[#16261E]">
                <ClipboardList size={15} className="text-[#166534]" />
                <span>Đơn hàng liên kết cần kho chuẩn bị ({pendingOrders.length})</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#576B60]">
                Đồng bộ danh sách đơn đang mở với bên Vận chuyển — bấm giữ hàng FEFO trực tiếp không cần gõ tay mã đơn.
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
                  className="h-8 w-52 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] pl-8 pr-2.5 text-xs outline-none focus:border-[#166534] focus:bg-white"
                />
              </label>
              <select
                value={orderFilter}
                onChange={(e) =>
                  setOrderFilter(e.target.value as "ALL" | "UNPREPARED" | "PREPARED" | "SHIPPING")
                }
                className="h-8 rounded-xl border border-[#E4DFD5] bg-white px-2.5 text-xs font-medium text-[#16261E] outline-none focus:border-[#166534]"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="UNPREPARED">Chờ kho chuẩn bị</option>
                <option value="PREPARED">Kho đã giữ / xuất</option>
                <option value="SHIPPING">Đang giao</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                  <th className="px-4 py-2.5">Mã đơn / Lô</th>
                  <th className="px-4 py-2.5">Người nhận</th>
                  <th className="px-4 py-2.5">Hàng hóa</th>
                  <th className="px-4 py-2.5">Tổng tiền</th>
                  <th className="px-4 py-2.5">Chuyến xe</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {filteredPendingOrders.slice(0, 12).map((order) => {
                  const status = orderStatusBadge(order.status);
                  const prep = prepStatusLabel(
                    order.preparationStatus,
                    order.preparationWarehouses
                  );
                  return (
                    <tr key={order.orderCode} className="hover:bg-[#FBF9F5]">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono font-bold text-amber-900">{order.orderCode}</p>
                        <p className="mt-0.5 text-[11px] text-[#576B60]">
                          Lô: {order.lotCode || "Chưa gán"}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#576B60]">
                          {formatDateTime(order.createdAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-[#16261E]">{order.receiverName}</p>
                        <p className="mt-0.5 flex max-w-[220px] items-start gap-1 text-[11px] text-[#576B60]">
                          <MapPin size={12} className="mt-0.5 shrink-0" />
                          <span className="line-clamp-2">{order.receiverAddress}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="max-w-[210px] truncate font-medium text-[#16261E]">
                          {order.productSummary || "—"}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#576B60]">
                          <Package size={12} />
                          {order.itemCount} sản phẩm
                          {order.deliverySlot ? ` · ${order.deliverySlot}` : ""}
                        </p>
                        <p className={`mt-1 text-[11px] font-semibold ${prep.cls}`}>
                          {prep.text}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono font-bold text-[#16261E]">
                        {formatVnd(order.total)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {order.shipmentCode ? (
                          <div>
                            <p className="font-mono text-[11px] font-bold text-amber-800">
                              {order.shipmentCode}
                            </p>
                            {order.shipmentDriverName && (
                              <p className="mt-0.5 text-[10px] text-[#576B60]">
                                {order.shipmentDriverName}
                                {order.shipmentVehicleNumber
                                  ? ` · ${order.shipmentVehicleNumber}`
                                  : ""}
                              </p>
                            )}
                            {order.shipmentTemperatureC != null && (
                              <span className="mt-0.5 inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-800">
                                <Thermometer size={10} />
                                {order.shipmentTemperatureC}°C
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#576B60]">Chưa gán chuyến</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${status.cls}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        {order.hasReservationInThisWarehouse ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            className="h-7 px-2.5 text-[11px]"
                            onClick={onJumpOrders}
                          >
                            Xuất &amp; Bàn giao
                          </Button>
                        ) : canOperate && onReserveOrder && order.preparationStatus !== "HANDED_OVER" ? (
                          <Button
                            size="sm"
                            disabled={!warehouseActive}
                            className="h-7 px-2.5 text-[11px]"
                            onClick={() => onReserveOrder(order.orderCode)}
                          >
                            Giữ hàng FEFO
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#576B60]">—</span>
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

      {defectReports.length > 0 && (
        <div className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/45 p-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-950">
            <MessageSquareWarning size={15} className="text-rose-600" />
            <span>Đối soát hàng lỗi ({defectReports.length} lô)</span>
          </div>
          <div className="space-y-2">
            {defectReports.slice(0, 5).map((report) => {
              const isDisputed = report.defectAckStatus === "DISPUTED";
              const isConfirmed = report.defectAckStatus === "CONFIRMED";
              const isResolved = report.defectAckStatus === "RESOLVED";
              const badgeClass = isDisputed
                ? "bg-rose-600 text-white"
                : isConfirmed
                  ? "bg-emerald-100 text-[#166534]"
                  : isResolved
                    ? "bg-sky-100 text-sky-900"
                    : "bg-amber-100 text-amber-900";
              const badgeLabel = isDisputed
                ? "Khiếu nại"
                : isConfirmed
                  ? "Đã xác nhận"
                  : isResolved
                    ? "Đã chốt"
                    : "Chờ xác nhận";
              return (
                <div
                  key={report.lotCode}
                  className={`rounded-xl border bg-white p-3 text-xs ${
                    isDisputed ? "border-rose-300 shadow-2xs" : "border-rose-200/70"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {report.defectEvidenceUrl && (
                        <a
                          href={resolveBackendUrl(report.defectEvidenceUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0"
                          title="Xem ảnh bằng chứng"
                        >
                          <img
                            src={resolveBackendUrl(report.defectEvidenceUrl)}
                            alt={`Ảnh lỗi ${report.lotCode}`}
                            className="h-12 w-16 rounded-lg border border-rose-200 object-cover"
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
                          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                            {badgeLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#576B60]">
                          Đạt{" "}
                          <strong className="text-[#166534]">
                            {quantity(report.receivedGoodKg)} / {quantity(report.declaredKg)} kg
                          </strong>{" "}
                          · Lỗi{" "}
                          <strong className="text-rose-700">
                            {quantity(report.damagedKg)} kg
                          </strong>
                          {report.defectNote ? ` · ${report.defectNote}` : ""}
                        </p>
                        {report.defectAckNote && (
                          <p className="text-[11px] text-rose-900">
                            <strong>Nông trại:</strong> {report.defectAckNote}
                          </p>
                        )}
                        {report.defectResolutionNote && (
                          <p className="text-[11px] text-sky-900">
                            <strong>Chốt ({report.defectResolvedBy ?? "Thủ kho"}):</strong>{" "}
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
                        placeholder="Nhập kết quả kiểm tra & chốt đối soát..."
                        className="h-8 min-w-[220px] flex-1 text-xs"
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
                        {submittingResolve ? "Đang gửi..." : "Gửi chốt"}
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
    </section>
  );
}
