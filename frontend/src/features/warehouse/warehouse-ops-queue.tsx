"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  Eye,
  FileClock,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  Package,
  PackageCheck,
  Phone,
  Printer,
  RotateCcw,
  Search,
  Thermometer,
  Trash2,
  Truck,
  X,
  Zap,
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
  StorageLocation,
  WarehouseDocument,
} from "@/types/warehouse";

interface Props {
  warehouseId: string;
  warehouseName?: string;
  warehouseActive?: boolean;
  canOperate?: boolean;
  documents: WarehouseDocument[];
  reservations: Reservation[];
  locations?: StorageLocation[];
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
  onRejectOpenOrder?: (orderId: number, orderCode: string) => void;
  onResolveDefectReport?: (
    lotCode: string,
    note: string,
    evidenceUrl?: string,
    faultParty?: string,
    resolutionAction?: string
  ) => Promise<boolean>;
  onReceiveTransfer: (doc: WarehouseDocument) => void;
  onOpenDocument: (doc: WarehouseDocument) => void;
  onJumpOrders: (orderCode?: string, shipmentCode?: string) => void;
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
      label: "Đủ hàng",
      cls: "border-emerald-200 bg-emerald-50 text-[#166534]",
    };
  }
  if (avail === "PARTIAL") {
    return {
      label: "Có một phần",
      cls: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "Chưa có tồn",
    cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]",
  };
}

function compactAddress(address?: string | null) {
  if (!address) return "—";
  const parts = address
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 2) return parts.join(", ");
  return parts.slice(-2).join(", ");
}

function isUrgentSlot(slot?: string | null) {
  if (!slot) return false;
  const s = slot.toLowerCase();
  return s.includes("hỏa tốc") || s.includes("hoa toc") || s.includes("trong ngày") || s.includes("24h");
}

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printPickingSlip(
  order: PendingWarehouseOrder,
  warehouseLabel: string,
  reservation: Reservation | undefined,
  locationMap: Map<string, StorageLocation>
) {
  if (typeof window === "undefined") return;
  const popup = window.open("", "_blank", "width=760,height=840");
  if (!popup) {
    toast.error("Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép popup để in phiếu.");
    return;
  }
  const rowsHtml = reservation?.lines?.length
    ? reservation.lines
        .map((line, idx) => {
          const loc = locationMap.get(line.locationId);
          const locLabel = loc ? `${loc.code} · ${loc.name}` : line.locationId;
          return `<tr>
            <td>${idx + 1}</td>
            <td><strong>${escapeHtml(line.lotCode)}</strong></td>
            <td>${escapeHtml(locLabel)}</td>
            <td>${escapeHtml(line.expiryDate || "—")}</td>
            <td style="text-align:right;font-weight:700">${quantity(line.quantityKg)} kg</td>
          </tr>`;
        })
        .join("")
    : (order.productSummary || "—")
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)
        .map(
          (name, idx) => `<tr>
            <td>${idx + 1}</td>
            <td colspan="3">${escapeHtml(name)}</td>
            <td style="text-align:right">—</td>
          </tr>`
        )
        .join("");

  popup.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Phiếu soạn hàng - ${escapeHtml(order.orderCode)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #16261e; margin: 24px; font-size: 13px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .meta { color: #576b60; font-size: 12px; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; border: 1px solid #d8d1c4; border-radius: 8px; padding: 12px; }
    .label { font-size: 10px; text-transform: uppercase; color: #576b60; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #d8d1c4; padding: 8px; text-align: left; font-size: 12px; }
    th { background: #f4f1ea; text-transform: uppercase; font-size: 10px; }
    .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 32px; text-align: center; }
    .sign div { padding-top: 48px; border-top: 1px dashed #9ca3af; font-size: 12px; }
  </style>
</head>
<body>
  <h1>PHIẾU SOẠN HÀNG KHO LẠNH · ${escapeHtml(order.orderCode)}</h1>
  <div class="meta">Kho xuất: <strong>${escapeHtml(warehouseLabel)}</strong> · In lúc: ${escapeHtml(new Date().toLocaleString("vi-VN"))}</div>
  <div class="grid">
    <div>
      <div class="label">Người nhận</div>
      <div><strong>${escapeHtml(order.receiverName)}</strong>${order.receiverPhone ? ` · ${escapeHtml(order.receiverPhone)}` : ""}</div>
      <div>${escapeHtml(order.receiverAddress)}</div>
    </div>
    <div>
      <div class="label">Thông tin giao vận</div>
      <div>Khung giao: <strong>${escapeHtml(order.deliverySlot || "Tiêu chuẩn")}</strong></div>
      <div>Chuyến xe: <strong>${escapeHtml(order.shipmentCode || "Chưa gán chuyến")}</strong></div>
      <div>Tổng đơn: <strong>${escapeHtml(formatVnd(order.total))}</strong></div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:36px">#</th>
        <th>Lô hàng / Sản phẩm</th>
        <th>Kệ lấy hàng</th>
        <th>Hạn dùng</th>
        <th style="text-align:right">Khối lượng</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="sign">
    <div>Thủ kho soạn hàng (Ký, ghi rõ họ tên)</div>
    <div>Tài xế / Người nhận bàn giao (Ký, ghi rõ họ tên)</div>
  </div>
</body>
</html>`);
  popup.document.close();
  popup.focus();
  popup.print();
}

export function WarehouseOpsQueue({
  warehouseId,
  warehouseName,
  warehouseActive = true,
  canOperate = true,
  documents,
  reservations,
  locations = [],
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
  onRejectOpenOrder,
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
  const [showOtherWarehouses, setShowOtherWarehouses] = useState(false);
  const [orderStageFilter, setOrderStageFilter] = useState<
    "ALL" | "NOT_PREPARED" | "PREPARING" | "PACKING" | "SHIPPING_OUT"
  >("ALL");
  const [orderSortBy, setOrderSortBy] = useState<"priority" | "createdAt" | "stage">("priority");
  const [orderSortDir, setOrderSortDir] = useState<"asc" | "desc">("asc");
  const [orderPage, setOrderPage] = useState(1);
  const [selectedOrderCodes, setSelectedOrderCodes] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [detailOrderCode, setDetailOrderCode] = useState<string | null>(null);
  const ORDER_PAGE_SIZE = 10;

  const locationMap = useMemo(
    () => new Map(locations.map((loc) => [loc.id, loc])),
    [locations]
  );

  const isOrderForThisWarehouse = (o: PendingWarehouseOrder) =>
    o.hasReservationInThisWarehouse ||
    !!o.packingDocumentId ||
    (o.preparationStatus === "NOT_PREPARED" && o.stockAvailabilityHere !== "NONE");

  const getOrderActionKind = (
    o: PendingWarehouseOrder
  ): "SHIP" | "PACK" | "PREPARE" | "NONE" => {
    const isShipping = (o.status || "").toUpperCase() === "SHIPPING";
    if (o.preparationStatus === "HANDED_OVER") return "NONE";
    if (o.packingDocumentId && canOperate && onShipOrder) return "SHIP";
    if (o.hasReservationInThisWarehouse && o.activeReservationId && canOperate && onPackOrder) {
      return "PACK";
    }
    if (
      o.preparationStatus === "NOT_PREPARED" &&
      o.stockAvailabilityHere !== "NONE" &&
      canOperate &&
      onPrepareOrder &&
      !isShipping
    ) {
      return "PREPARE";
    }
    return "NONE";
  };

  useEffect(() => {
    setOrderPage(1);
    setSelectedOrderCodes([]);
  }, [warehouseId, orderQuery, orderStageFilter, showOtherWarehouses]);

  useEffect(() => {
    if (!detailOrderCode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetailOrderCode(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [detailOrderCode]);

  const detailOrder = useMemo(
    () => pendingOrders.find((o) => o.orderCode === detailOrderCode) ?? null,
    [pendingOrders, detailOrderCode]
  );

  const detailReservation = useMemo(() => {
    if (!detailOrder) return undefined;
    if (detailOrder.activeReservationId) {
      const byId = reservations.find((r) => r.id === detailOrder.activeReservationId);
      if (byId) return byId;
    }
    return reservations.find(
      (r) =>
        (r.orderCode && r.orderCode === detailOrder.orderCode) ||
        r.orderId === detailOrder.id
    );
  }, [detailOrder, reservations]);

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

  const scopedPendingOrders = useMemo(() => {
    if (showOtherWarehouses) return pendingOrders;
    return pendingOrders.filter(isOrderForThisWarehouse);
  }, [pendingOrders, showOtherWarehouses]);

  const otherWarehouseOrderCount = useMemo(
    () => pendingOrders.filter((o) => !isOrderForThisWarehouse(o)).length,
    [pendingOrders]
  );

  const orderStageCounts = useMemo(() => {
    const counts = {
      ALL: scopedPendingOrders.length,
      NOT_PREPARED: 0,
      PREPARING: 0,
      PACKING: 0,
      SHIPPING_OUT: 0,
    };
    for (const o of scopedPendingOrders) {
      if (o.preparationStatus === "NOT_PREPARED") counts.NOT_PREPARED++;
      else if (o.preparationStatus === "RESERVED") counts.PREPARING++;
      else if (
        o.preparationStatus === "DISPATCHED" ||
        o.preparationStatus === "PARTIALLY_DISPATCHED"
      ) {
        counts.PACKING++;
      } else if (o.preparationStatus === "HANDED_OVER") {
        counts.SHIPPING_OUT++;
      }
    }
    return counts;
  }, [scopedPendingOrders]);

  const filteredPendingOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    const list = scopedPendingOrders.filter((o) => {
      const matchStage =
        orderStageFilter === "ALL" ||
        (orderStageFilter === "NOT_PREPARED" && o.preparationStatus === "NOT_PREPARED") ||
        (orderStageFilter === "PREPARING" && o.preparationStatus === "RESERVED") ||
        (orderStageFilter === "PACKING" &&
          (o.preparationStatus === "DISPATCHED" ||
            o.preparationStatus === "PARTIALLY_DISPATCHED")) ||
        (orderStageFilter === "SHIPPING_OUT" && o.preparationStatus === "HANDED_OVER");
      const matchQuery =
        !q ||
        o.orderCode.toLowerCase().includes(q) ||
        (o.lotCode || "").toLowerCase().includes(q) ||
        o.receiverName.toLowerCase().includes(q) ||
        o.productSummary.toLowerCase().includes(q) ||
        (o.shipmentCode || "").toLowerCase().includes(q);
      return matchStage && matchQuery;
    });

    const sorted = [...list].sort((a, b) => {
      if (orderSortBy === "createdAt") {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return orderSortDir === "asc" ? ta - tb : tb - ta;
      }
      if (orderSortBy === "stage") {
        const sa = prepStatusLabel(a.preparationStatus).stage;
        const sb = prepStatusLabel(b.preparationStatus).stage;
        if (sa !== sb) return orderSortDir === "asc" ? sa - sb : sb - sa;
      }
      const urgentA = isUrgentSlot(a.deliverySlot) ? 0 : 1;
      const urgentB = isUrgentSlot(b.deliverySlot) ? 0 : 1;
      if (urgentA !== urgentB) return urgentA - urgentB;
      const localA = isOrderForThisWarehouse(a) ? 0 : 1;
      const localB = isOrderForThisWarehouse(b) ? 0 : 1;
      if (localA !== localB) return localA - localB;
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });
    return sorted;
  }, [scopedPendingOrders, orderQuery, orderStageFilter, orderSortBy, orderSortDir]);

  const totalOrderPages = Math.max(1, Math.ceil(filteredPendingOrders.length / ORDER_PAGE_SIZE));
  const safeOrderPage = Math.min(orderPage, totalOrderPages);
  const pagedPendingOrders = useMemo(() => {
    const start = (safeOrderPage - 1) * ORDER_PAGE_SIZE;
    return filteredPendingOrders.slice(start, start + ORDER_PAGE_SIZE);
  }, [filteredPendingOrders, safeOrderPage]);

  const selectedOrders = useMemo(
    () =>
      filteredPendingOrders.filter((o) => selectedOrderCodes.includes(o.orderCode)),
    [filteredPendingOrders, selectedOrderCodes]
  );

  const toggleOrderSort = (col: "priority" | "createdAt" | "stage") => {
    if (orderSortBy === col) {
      setOrderSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setOrderSortBy(col);
      setOrderSortDir(col === "createdAt" ? "asc" : "asc");
    }
  };

  const runBulkAction = async (kind: "PREPARE" | "PACK" | "SHIP") => {
    const targets = selectedOrders.filter((o) => getOrderActionKind(o) === kind);
    if (targets.length === 0) return;
    setBulkBusy(true);
    let ok = 0;
    try {
      for (const order of targets) {
        let res = false;
        if (kind === "PREPARE" && onPrepareOrder) {
          res = await onPrepareOrder(order.id, order.orderCode);
        } else if (kind === "PACK" && onPackOrder && order.activeReservationId) {
          res = await onPackOrder(order.activeReservationId, order.orderCode);
        } else if (kind === "SHIP" && onShipOrder && order.packingDocumentId) {
          res = await onShipOrder(order.packingDocumentId, order.orderCode, order.shipmentCode);
        }
        if (res) ok++;
      }
      if (ok > 0) {
        const verb =
          kind === "PREPARE" ? "chuẩn bị" : kind === "PACK" ? "đóng hàng" : "chuyển đi";
        toast.success(`Đã ${verb} thành công ${ok}/${targets.length} đơn.`);
      }
      setSelectedOrderCodes([]);
    } finally {
      setBulkBusy(false);
    }
  };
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
                {pickupShipments.slice(0, 8).map((s) => {
                  const firstOrderCode = (s.orderCodes || "")
                    .split(/[,;\s]+/)
                    .map((c) => c.replace(/^#/, "").trim())
                    .find(Boolean);
                  const matchedOrder = firstOrderCode
                    ? pendingOrders.find(
                        (o) => o.orderCode.toUpperCase() === firstOrderCode.toUpperCase()
                      )
                    : undefined;
                  const matchedRes = firstOrderCode
                    ? reservations.find(
                        (r) =>
                          (r.status === "ACTIVE" || r.status === "PARTIALLY_CONSUMED") &&
                          r.orderCode?.toUpperCase() === firstOrderCode.toUpperCase()
                      )
                    : undefined;
                  const readyToLoad =
                    !s.handedOver &&
                    (!!matchedOrder?.packingDocumentId ||
                      matchedOrder?.preparationStatus === "DISPATCHED" ||
                      matchedOrder?.preparationStatus === "PARTIALLY_DISPATCHED" ||
                      !!matchedRes);
                  return (
                  <tr key={s.id} className="hover:bg-[#FBF9F5]">
                    <td className="px-3 py-3 align-top">
                      <button
                        type="button"
                        onClick={() =>
                          setShipmentPreview({
                            shipmentCode: s.shipmentCode,
                            direction: "OUTBOUND",
                            statusLabel: s.handedOver
                              ? "Đã bàn giao"
                              : readyToLoad
                                ? "Sẵn sàng lên xe"
                                : "Chờ kho đóng hàng",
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
                            : readyToLoad
                              ? "bg-sky-100 text-sky-900"
                              : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {s.handedOver
                          ? "Đã bàn giao"
                          : readyToLoad
                            ? "Sẵn sàng lên xe"
                            : "Chờ kho đóng hàng"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right align-top">
                      {!s.handedOver ? (
                        <Button
                          size="sm"
                          variant={readyToLoad ? "primary" : "secondary"}
                          className="h-7 whitespace-nowrap px-2.5 text-[11px]"
                          onClick={() => onJumpOrders(firstOrderCode, s.shipmentCode)}
                        >
                          {readyToLoad ? "Xác nhận lên xe" : "Chuẩn bị & Đóng hàng"}
                        </Button>
                      ) : (
                        <span className="whitespace-nowrap text-[11px] font-medium text-[#166534]">
                          Hoàn tất
                        </span>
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

      {activeQueueTab === "orders" && pendingOrders.length > 0 && (() => {
        const actionableOnPage = pagedPendingOrders.filter(
          (o) => getOrderActionKind(o) !== "NONE"
        );
        const allActionableSelected =
          actionableOnPage.length > 0 &&
          actionableOnPage.every((o) => selectedOrderCodes.includes(o.orderCode));
        const bulkPrepareCount = selectedOrders.filter(
          (o) => getOrderActionKind(o) === "PREPARE"
        ).length;
        const bulkPackCount = selectedOrders.filter(
          (o) => getOrderActionKind(o) === "PACK"
        ).length;
        const bulkShipCount = selectedOrders.filter(
          (o) => getOrderActionKind(o) === "SHIP"
        ).length;

        const stagePills: {
          key: "ALL" | "NOT_PREPARED" | "PREPARING" | "PACKING" | "SHIPPING_OUT";
          label: string;
          count: number;
        }[] = [
          { key: "ALL", label: "Tất cả", count: orderStageCounts.ALL },
          { key: "NOT_PREPARED", label: "Chờ chuẩn bị", count: orderStageCounts.NOT_PREPARED },
          { key: "PREPARING", label: "Đang chuẩn bị", count: orderStageCounts.PREPARING },
          { key: "PACKING", label: "Đang đóng hàng", count: orderStageCounts.PACKING },
          { key: "SHIPPING_OUT", label: "Đang chuyển đi", count: orderStageCounts.SHIPPING_OUT },
        ];

        return (
          <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
            <div className="space-y-2.5 border-b border-[#EFECE4] px-4 py-3">
              <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#16261E]">
                    <ClipboardList size={15} className="text-[#166534]" />
                    <span>
                      Đơn cần kho xử lý ({scopedPendingOrders.length}
                      {!showOtherWarehouses && otherWarehouseOrderCount > 0
                        ? ` tại kho này · +${otherWarehouseOrderCount} kho khác`
                        : ""}
                      )
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#576B60]">
                    Bấm vào mã đơn để mở <strong>Phiếu soạn hàng</strong> (chi tiết lô, kệ lấy hàng &amp; nút in).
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
                      placeholder="Mã đơn, món, người nhận…"
                      className="h-8 w-48 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] pl-8 pr-2.5 text-xs outline-none focus:border-[#166534] focus:bg-white"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowOtherWarehouses((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-semibold transition ${
                      showOtherWarehouses
                        ? "border-sky-300 bg-sky-50 text-sky-900"
                        : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        showOtherWarehouses ? "bg-sky-600" : "bg-[#B8B0A0]"
                      }`}
                    />
                    Xem đơn kho khác ({otherWarehouseOrderCount})
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {stagePills.map((pill) => {
                    const active = orderStageFilter === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={() => setOrderStageFilter(pill.key)}
                        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                          active
                            ? "border-[#166534] bg-[#166534] text-white"
                            : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                        }`}
                      >
                        <span>{pill.label}</span>
                        <span
                          className={`rounded-full px-1.5 text-[10px] font-mono font-bold ${
                            active ? "bg-white/20 text-white" : "bg-white text-[#16261E]"
                          }`}
                        >
                          {pill.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <span className="text-[10px] text-[#576B60]">
                  Sắp xếp:{" "}
                  <strong className="text-[#16261E]">
                    {orderSortBy === "priority"
                      ? "Ưu tiên hỏa tốc"
                      : orderSortBy === "createdAt"
                        ? orderSortDir === "asc"
                          ? "Đặt cũ nhất (FIFO)"
                          : "Đặt mới nhất"
                        : orderSortDir === "asc"
                          ? "Tiến độ tăng dần"
                          : "Tiến độ giảm dần"}
                  </strong>
                </span>
              </div>
            </div>

            {selectedOrders.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50/70 px-4 py-2 text-xs">
                <span className="font-semibold text-[#16261E]">
                  Đã chọn <strong className="font-mono text-[#166534]">{selectedOrders.length}</strong> đơn
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {bulkPrepareCount > 0 && (
                    <Button
                      size="sm"
                      disabled={bulkBusy || !warehouseActive}
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => void runBulkAction("PREPARE")}
                    >
                      Chuẩn bị hàng loạt ({bulkPrepareCount})
                    </Button>
                  )}
                  {bulkPackCount > 0 && (
                    <Button
                      size="sm"
                      disabled={bulkBusy || !warehouseActive}
                      className="h-7 bg-amber-600 px-2.5 text-[11px] text-white hover:bg-amber-700"
                      onClick={() => void runBulkAction("PACK")}
                    >
                      Đóng hàng loạt ({bulkPackCount})
                    </Button>
                  )}
                  {bulkShipCount > 0 && (
                    <Button
                      size="sm"
                      disabled={bulkBusy || !warehouseActive}
                      className="h-7 bg-sky-700 px-2.5 text-[11px] text-white hover:bg-sky-800"
                      onClick={() => void runBulkAction("SHIP")}
                    >
                      Chuyển đi hàng loạt ({bulkShipCount})
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedOrderCodes([])}
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[#576B60] hover:bg-white hover:text-[#16261E]"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                    <th className="w-9 px-3 py-2.5">
                      {canOperate && actionableOnPage.length > 0 && (
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả đơn có thể thao tác trên trang"
                          checked={allActionableSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedOrderCodes(actionableOnPage.map((o) => o.orderCode));
                            } else {
                              setSelectedOrderCodes([]);
                            }
                          }}
                          className="h-3.5 w-3.5 rounded border-[#D8D1C4] accent-[#166534]"
                        />
                      )}
                    </th>
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleOrderSort("createdAt")}
                        className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                      >
                        Mã đơn / Giờ đặt
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th className="px-3 py-2.5">Hàng cần soạn &amp; Người nhận</th>
                    <th className="px-3 py-2.5">Tồn kho &amp; Điều phối</th>
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleOrderSort("stage")}
                        className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                      >
                        Tiến độ &amp; Chuyến xe
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {pagedPendingOrders.map((order) => {
                    const prep = prepStatusLabel(
                      order.preparationStatus,
                      order.preparationWarehouses
                    );
                    const availBadge = stockAvailabilityBadge(order.stockAvailabilityHere);
                    const isShipping = (order.status || "").toUpperCase() === "SHIPPING";
                    const actionKind = getOrderActionKind(order);
                    const urgent = isUrgentSlot(order.deliverySlot);
                    const isChecked = selectedOrderCodes.includes(order.orderCode);
                    const matchedRes = order.activeReservationId
                      ? reservations.find((r) => r.id === order.activeReservationId)
                      : undefined;
                    const reservedKg = matchedRes
                      ? roundKg(matchedRes.lines.reduce((s, l) => s + l.quantityKg, 0))
                      : null;

                    return (
                      <tr
                        key={order.orderCode}
                        className={`transition hover:bg-[#FBF9F5] ${
                          isChecked ? "bg-emerald-50/40" : ""
                        }`}
                      >
                        <td className="px-3 py-2.5 align-top">
                          {canOperate && actionKind !== "NONE" && (
                            <input
                              type="checkbox"
                              aria-label={`Chọn đơn ${order.orderCode}`}
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedOrderCodes((prev) => [...prev, order.orderCode]);
                                } else {
                                  setSelectedOrderCodes((prev) =>
                                    prev.filter((c) => c !== order.orderCode)
                                  );
                                }
                              }}
                              className="mt-0.5 h-3.5 w-3.5 rounded border-[#D8D1C4] accent-[#166534]"
                            />
                          )}
                        </td>

                        <td className="px-3 py-2.5 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailOrderCode(order.orderCode)}
                              className="whitespace-nowrap font-mono font-bold text-amber-900 hover:text-[#166534] hover:underline"
                            >
                              {order.orderCode}
                            </button>
                            {urgent && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                                <Zap size={9} />
                                Gấp
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 whitespace-nowrap text-[10px] text-[#576B60]">
                            {formatDateTime(order.createdAt)}
                          </p>
                          {order.lotCode && (
                            <p className="mt-0.5 whitespace-nowrap font-mono text-[10px] text-[#576B60]">
                              Lô: {order.lotCode}
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-2.5 align-top">
                          <button
                            type="button"
                            onClick={() => setDetailOrderCode(order.orderCode)}
                            className="block max-w-[260px] truncate text-left font-semibold text-[#16261E] hover:text-[#166534] hover:underline"
                            title={order.productSummary || "—"}
                          >
                            {order.productSummary || "—"}
                          </button>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#576B60]">
                            <span className="inline-flex items-center gap-1 font-medium text-[#16261E]">
                              <Package size={11} />
                              {order.itemCount} món
                              {reservedKg != null && reservedKg > 0
                                ? ` · ${quantity(reservedKg)} kg`
                                : ""}
                            </span>
                            <span>·</span>
                            <span className="truncate max-w-[180px]" title={order.receiverAddress}>
                              {order.receiverName} ({compactAddress(order.receiverAddress)})
                            </span>
                          </p>
                        </td>

                        <td className="px-3 py-2.5 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${availBadge.cls}`}
                            >
                              {availBadge.label}
                            </span>
                            {order.preparationWarehouses && !order.hasReservationInThisWarehouse ? (
                              (() => {
                                const assignedWh = findAccessibleWarehouseByNames(
                                  order.preparationWarehouses
                                );
                                return assignedWh && onSwitchWarehouse ? (
                                  <button
                                    type="button"
                                    onClick={() => onSwitchWarehouse(assignedWh.id)}
                                    className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 hover:underline"
                                  >
                                    Kho xử lý: {assignedWh.name} →
                                  </button>
                                ) : (
                                  <span className="max-w-[180px] truncate text-[10px] text-[#576B60]">
                                    Tại: {order.preparationWarehouses}
                                  </span>
                                );
                              })()
                            ) : order.suggestedWarehouses && order.stockAvailabilityHere !== "FULL" ? (
                              (() => {
                                const targetWh = findAccessibleWarehouseByNames(
                                  order.suggestedWarehouses
                                );
                                return targetWh && onSwitchWarehouse ? (
                                  <button
                                    type="button"
                                    onClick={() => onSwitchWarehouse(targetWh.id)}
                                    className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 hover:underline"
                                  >
                                    Có tồn: {targetWh.name} →
                                  </button>
                                ) : (
                                  <span className="max-w-[180px] truncate text-[10px] text-sky-800">
                                    Có tồn: {order.suggestedWarehouses}
                                  </span>
                                );
                              })()
                            ) : null}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-top">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${prep.badgeCls}`}
                            >
                              {prep.shortLabel}
                            </span>
                            <div
                              className="flex items-center gap-1"
                              title={FULFILLMENT_STEPS.join(" → ")}
                            >
                              {FULFILLMENT_STEPS.map((stepLabel, idx) => (
                                <span
                                  key={stepLabel}
                                  className={`h-1.5 w-4 rounded-full transition ${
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
                            {order.shipmentCode ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setShipmentPreview({
                                    shipmentCode: order.shipmentCode!,
                                    direction: "OUTBOUND",
                                    statusLabel: order.shipmentStatus || prep.shortLabel,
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
                                className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[10px] font-bold text-amber-800 hover:underline"
                              >
                                <Truck size={10} />
                                {order.shipmentCode}
                                {order.shipmentTemperatureC != null
                                  ? ` · ${order.shipmentTemperatureC}°C`
                                  : ""}
                              </button>
                            ) : (
                              <p className="text-[10px] text-[#8B978E]">Chưa gán chuyến</p>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailOrderCode(order.orderCode)}
                              title="Xem phiếu soạn hàng & chi tiết đơn"
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E4DFD5] bg-[#FBF9F5] px-2 text-[11px] font-semibold text-[#16261E] hover:bg-[#F4F1EA]"
                            >
                              <Eye size={12} />
                              <span className="hidden xl:inline">Phiếu</span>
                            </button>

                            {order.preparationStatus === "HANDED_OVER" ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#166534]">
                                <CheckCircle2 size={13} />
                                Đã bàn giao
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
                              !order.packingDocumentId ? (
                              (() => {
                                const assignedWh = findAccessibleWarehouseByNames(
                                  order.preparationWarehouses
                                );
                                return assignedWh && onSwitchWarehouse ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    className="h-7 whitespace-nowrap border-sky-200 bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                                    title={`Chuyển sang ${assignedWh.name} để xử lý tiếp`}
                                    onClick={() => onSwitchWarehouse(assignedWh.id)}
                                  >
                                    Mở kho xử lý →
                                  </Button>
                                ) : (
                                  <span className="inline-flex whitespace-nowrap rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2 py-0.5 text-[10px] font-semibold text-[#576B60]">
                                    Kho khác xử lý
                                  </span>
                                );
                              })()
                            ) : canOperate && onPrepareOrder && !isShipping ? (
                              order.stockAvailabilityHere === "NONE" ? (() => {
                                const targetWh = findAccessibleWarehouseByNames(
                                  order.suggestedWarehouses
                                );
                                return targetWh && onSwitchWarehouse ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    className="h-7 whitespace-nowrap border-sky-200 bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                                    title={`Kho này hết tồn. Chuyển sang ${targetWh.name} để chuẩn bị hàng`}
                                    onClick={() => onSwitchWarehouse(targetWh.id)}
                                  >
                                    Mở kho có tồn →
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={!warehouseActive}
                                    className="h-7 whitespace-nowrap px-2.5 text-[11px]"
                                    title="Kho này chưa có tồn khả dụng — nhập lô mới để chuẩn bị đơn"
                                    onClick={() => onCreateDocument("INBOUND")}
                                  >
                                    Nhập lô mới
                                  </Button>
                                );
                              })() : (
                                <Button
                                  size="sm"
                                  disabled={
                                    !warehouseActive ||
                                    busyOrderCode === order.orderCode
                                  }
                                  title="Bắt đầu chuẩn bị hàng ngay cho đơn này"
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
                                  {busyOrderCode === order.orderCode
                                    ? "Đang xử lý…"
                                    : "Chuẩn bị hàng"}
                                </Button>
                              )
                            ) : (
                              <span className="whitespace-nowrap text-[11px] text-[#576B60]">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredPendingOrders.length === 0 ? (
              <div className="space-y-2 p-6 text-center text-xs text-[#576B60]">
                <p>
                  {!showOtherWarehouses && otherWarehouseOrderCount > 0
                    ? `Kho ${warehouseName || "này"} hiện không có đơn cần chuẩn bị khớp bộ lọc.`
                    : "Không có đơn hàng nào khớp bộ lọc."}
                </p>
                {!showOtherWarehouses && otherWarehouseOrderCount > 0 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8 text-xs"
                    onClick={() => setShowOtherWarehouses(true)}
                  >
                    Hiện {otherWarehouseOrderCount} đơn thuộc kho khác
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] bg-[#FBF9F5] px-4 py-2 text-[11px] text-[#576B60]">
                <span>
                  Hiển thị{" "}
                  <strong className="font-mono text-[#16261E]">
                    {(safeOrderPage - 1) * ORDER_PAGE_SIZE + 1}–
                    {Math.min(safeOrderPage * ORDER_PAGE_SIZE, filteredPendingOrders.length)}
                  </strong>{" "}
                  / <strong className="font-mono text-[#16261E]">{filteredPendingOrders.length}</strong> đơn
                </span>
                {totalOrderPages > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safeOrderPage <= 1}
                      onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
                      className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[#E4DFD5] bg-white px-2 font-semibold text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                    >
                      <ChevronLeft size={13} />
                      Trước
                    </button>
                    <span className="px-2 font-mono font-semibold text-[#16261E]">
                      {safeOrderPage} / {totalOrderPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeOrderPage >= totalOrderPages}
                      onClick={() => setOrderPage((p) => Math.min(totalOrderPages, p + 1))}
                      className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[#E4DFD5] bg-white px-2 font-semibold text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                    >
                      Sau
                      <ChevronRight size={13} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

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
            onClick={() => onJumpOrders()}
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

      {detailOrder && (() => {
        const prep = prepStatusLabel(
          detailOrder.preparationStatus,
          detailOrder.preparationWarehouses
        );
        const status = orderStatusBadge(detailOrder.status);
        const availBadge = stockAvailabilityBadge(detailOrder.stockAvailabilityHere);
        const isShipping = (detailOrder.status || "").toUpperCase() === "SHIPPING";
        const parsedProducts = (detailOrder.productSummary || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const totalReservedKg = detailReservation
          ? roundKg(detailReservation.lines.reduce((sum, l) => sum + l.quantityKg, 0))
          : null;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Phiếu soạn hàng ${detailOrder.orderCode}`}
            className="fixed inset-0 z-50 flex justify-end"
          >
            <button
              type="button"
              aria-label="Đóng phiếu soạn hàng"
              className="absolute inset-0 cursor-default bg-[#16261E]/30 backdrop-blur-[1px]"
              onClick={() => setDetailOrderCode(null)}
            />
            <aside className="relative z-10 flex h-full w-full max-w-xl flex-col rounded-l-2xl border-l border-[#E4DFD5] bg-[#FBF9F5] shadow-2xl">
              <header className="flex items-start justify-between gap-3 rounded-tl-2xl border-b border-[#E4DFD5] bg-white px-5 py-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-mono text-base font-bold text-[#16261E]">
                      {detailOrder.orderCode}
                    </h2>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${prep.badgeCls}`}
                    >
                      {prep.shortLabel}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${status.cls}`}
                    >
                      {status.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#576B60]">
                    Đặt lúc {formatDateTime(detailOrder.createdAt)} ·{" "}
                    {detailOrder.deliverySlot || "Giao tiêu chuẩn"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8 gap-1 px-2.5 text-xs"
                    onClick={() =>
                      printPickingSlip(
                        detailOrder,
                        warehouseName || "Kho lạnh",
                        detailReservation,
                        locationMap
                      )
                    }
                  >
                    <Printer size={13} />
                    In phiếu
                  </Button>
                  <button
                    type="button"
                    aria-label="Đóng"
                    className="rounded-lg p-1.5 text-[#576B60] transition hover:bg-[#F4F1EA] hover:text-[#16261E]"
                    onClick={() => setDetailOrderCode(null)}
                  >
                    <X size={18} />
                  </button>
                </div>
              </header>

              <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
                {/* 4-step fulfillment stepper */}
                <div className="rounded-2xl border border-[#E4DFD5] bg-white p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                    Tiến trình chuẩn bị tại kho
                  </p>
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    {FULFILLMENT_STEPS.map((label, idx) => {
                      const active = idx <= prep.stage;
                      return (
                        <div key={label} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              active ? "bg-[#166534]" : "bg-[#E4DFD5]"
                            }`}
                          />
                          <p
                            className={`text-[10px] font-semibold ${
                              active ? "text-[#16261E]" : "text-[#8B978E]"
                            }`}
                          >
                            {idx + 1}. {label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Receiver & order meta */}
                <div className="grid gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase text-[#576B60]">
                      Người nhận &amp; Địa chỉ
                    </p>
                    <p className="font-bold text-[#16261E]">{detailOrder.receiverName}</p>
                    {detailOrder.receiverPhone && (
                      <p className="inline-flex items-center gap-1 font-mono text-[11px] text-[#576B60]">
                        <Phone size={11} />
                        {detailOrder.receiverPhone}
                      </p>
                    )}
                    <p className="flex items-start gap-1 text-[11px] text-[#576B60]">
                      <MapPin size={12} className="mt-0.5 shrink-0" />
                      <span>{detailOrder.receiverAddress}</span>
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase text-[#576B60]">
                      Giá trị &amp; Điều phối
                    </p>
                    <p className="font-mono text-base font-bold text-[#16261E]">
                      {formatVnd(detailOrder.total)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${availBadge.cls}`}
                      >
                        {availBadge.label}
                      </span>
                      {detailOrder.lotCode && (
                        <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#16261E]">
                          Lô {detailOrder.lotCode}
                        </span>
                      )}
                    </div>
                    {detailOrder.preparationWarehouses && (
                      <p className="text-[11px] text-[#576B60]">
                        Kho xử lý: <strong className="text-[#16261E]">{detailOrder.preparationWarehouses}</strong>
                      </p>
                    )}
                  </div>
                </div>

                {/* Picking lines (lot & shelf allocations) */}
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[#16261E]">
                      Phiếu soạn hàng ({detailOrder.itemCount} món
                      {totalReservedKg != null && totalReservedKg > 0
                        ? ` · ${quantity(totalReservedKg)} kg`
                        : ""}
                      )
                    </h3>
                  </div>

                  {detailReservation && detailReservation.lines.length > 0 ? (
                    <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#EFECE4] bg-[#FBF9F5] text-[10px] font-bold uppercase text-[#576B60]">
                          <tr>
                            <th className="px-3 py-2">Lô hàng</th>
                            <th className="px-3 py-2">Kệ lấy hàng</th>
                            <th className="px-3 py-2">Hạn dùng</th>
                            <th className="px-3 py-2 text-right">Cần soạn</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFECE4]">
                          {detailReservation.lines.map((line) => {
                            const loc = locationMap.get(line.locationId);
                            return (
                              <tr key={`${line.balanceId}-${line.lotId}`}>
                                <td className="px-3 py-2.5 font-mono font-bold text-[#16261E]">
                                  {line.lotCode}
                                </td>
                                <td className="px-3 py-2.5">
                                  {loc ? (
                                    <div>
                                      <span className="font-mono font-bold text-[#166534]">
                                        {loc.code}
                                      </span>
                                      <p className="text-[10px] text-[#576B60]">{loc.name}</p>
                                    </div>
                                  ) : (
                                    <span className="font-mono text-[11px] text-[#576B60]">
                                      {line.locationId.slice(0, 8)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-[11px] text-[#576B60]">
                                  {line.expiryDate || "—"}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-[#166534]">
                                  {quantity(line.quantityKg)} kg
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="space-y-2 rounded-2xl border border-[#E4DFD5] bg-white p-3.5">
                      <ul className="space-y-1.5">
                        {parsedProducts.map((prod, idx) => (
                          <li
                            key={`${prod}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#EFECE4] bg-[#FBF9F5] px-3 py-2"
                          >
                            <span className="font-medium text-[#16261E]">
                              {idx + 1}. {prod}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${availBadge.cls}`}
                            >
                              {availBadge.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-[11px] text-[#576B60]">
                        Bấm <strong>Chuẩn bị hàng</strong> để hệ thống tự chọn lô cận hạn nhất và chỉ rõ mã kệ cần lấy.
                      </p>
                      {detailOrder.suggestedWarehouses &&
                        detailOrder.stockAvailabilityHere !== "FULL" &&
                        (() => {
                          const targetWh = findAccessibleWarehouseByNames(
                            detailOrder.suggestedWarehouses
                          );
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900">
                              <span>Kho đang có tồn:</span>
                              {targetWh && onSwitchWarehouse ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailOrderCode(null);
                                    onSwitchWarehouse(targetWh.id);
                                  }}
                                  className="font-bold underline hover:text-sky-700"
                                >
                                  Chuyển sang {targetWh.name} →
                                </button>
                              ) : (
                                <strong>{detailOrder.suggestedWarehouses}</strong>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  )}
                </section>

                {/* Linked shipment */}
                {detailOrder.shipmentCode && (
                  <div className="rounded-2xl border border-[#E4DFD5] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono font-bold text-amber-900">
                        <Truck size={14} />
                        {detailOrder.shipmentCode}
                      </span>
                      {detailOrder.shipmentTemperatureC != null && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-800">
                          <Thermometer size={11} />
                          {detailOrder.shipmentTemperatureC}°C
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-[#576B60]">
                      {detailOrder.shipmentDriverName || "Tài xế"}
                      {detailOrder.shipmentVehicleNumber
                        ? ` · ${detailOrder.shipmentVehicleNumber}`
                        : ""}
                    </p>
                  </div>
                )}
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4DFD5] bg-white px-5 py-3">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setDetailOrderCode(null)}
                  >
                    Đóng
                  </Button>
                  {canOperate &&
                    onRejectOpenOrder &&
                    detailOrder.preparationStatus !== "HANDED_OVER" &&
                    !isShipping && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="border-rose-200 text-rose-700 hover:bg-rose-50"
                        onClick={() => {
                          setDetailOrderCode(null);
                          onRejectOpenOrder(detailOrder.id, detailOrder.orderCode);
                        }}
                      >
                        Hủy đơn (thiếu hàng)
                      </Button>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {detailOrder.packingDocumentId && canOperate && onShipOrder ? (
                    <Button
                      size="sm"
                      disabled={!warehouseActive || busyOrderCode === detailOrder.orderCode}
                      className="bg-sky-700 text-white hover:bg-sky-800"
                      onClick={async () => {
                        setBusyOrderCode(detailOrder.orderCode);
                        try {
                          await onShipOrder(
                            detailOrder.packingDocumentId!,
                            detailOrder.orderCode,
                            detailOrder.shipmentCode
                          );
                        } finally {
                          setBusyOrderCode(null);
                        }
                      }}
                    >
                      Chuyển đi
                    </Button>
                  ) : detailOrder.hasReservationInThisWarehouse &&
                    detailOrder.activeReservationId &&
                    canOperate &&
                    onPackOrder ? (
                    <Button
                      size="sm"
                      disabled={!warehouseActive || busyOrderCode === detailOrder.orderCode}
                      className="bg-amber-600 text-white hover:bg-amber-700"
                      onClick={async () => {
                        setBusyOrderCode(detailOrder.orderCode);
                        try {
                          await onPackOrder(
                            detailOrder.activeReservationId!,
                            detailOrder.orderCode
                          );
                        } finally {
                          setBusyOrderCode(null);
                        }
                      }}
                    >
                      Đóng hàng
                    </Button>
                  ) : detailOrder.preparationStatus === "NOT_PREPARED" &&
                    canOperate &&
                    onPrepareOrder &&
                    !isShipping ? (
                    <Button
                      size="sm"
                      disabled={
                        !warehouseActive ||
                        detailOrder.stockAvailabilityHere === "NONE" ||
                        busyOrderCode === detailOrder.orderCode
                      }
                      onClick={async () => {
                        setBusyOrderCode(detailOrder.orderCode);
                        try {
                          await onPrepareOrder(detailOrder.id, detailOrder.orderCode);
                        } finally {
                          setBusyOrderCode(null);
                        }
                      }}
                    >
                      Chuẩn bị hàng
                    </Button>
                  ) : null}
                </div>
              </footer>
            </aside>
          </div>
        );
      })()}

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
