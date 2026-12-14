"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  MoreHorizontal,
  Package,
  RefreshCw,
  Search,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ORDER_STATUS_LABELS,
  WarehouseErrorNotice as ErrorNotice,
  WarehouseStatusBadge as StatusBadge,
  formatTime as time,
  quantity,
  roundKg,
} from "./warehouse-utils";
import type {
  PendingWarehouseOrder,
  Reservation,
  StorageLocation,
} from "@/types/warehouse";

function normalizeSearch(text?: string | null) {
  return (text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function canReprepareReservation(r: Reservation, hasConsumedInOrder: boolean) {
  const awaitingPayment = r.orderStatus === "PENDING_PAYMENT";
  const remainingKg = r.lines.reduce(
    (sum, line) => sum + line.quantityKg - (line.dispatchedKg ?? 0),
    0
  );
  const st = (r.orderStatus ?? "").toUpperCase();
  if (st === "SHIPPING" && hasConsumedInOrder) return false;
  const openOrder = ["PENDING", "CONFIRMED", "PAID", "PROCESSING"].includes(st);
  return (
    ["RELEASED", "EXPIRED"].includes(r.status) &&
    openOrder &&
    !awaitingPayment &&
    remainingKg > 0.001
  );
}

interface GroupedOrderReservation {
  key: string;
  orderId: number;
  orderCode?: string;
  orderLabel: string;
  orderStatus?: string | null;
  awaitingPayment: boolean;
  reservations: Reservation[];
  activeReservations: Reservation[];
  reprepareReservations: Reservation[];
  primaryActive?: Reservation;
  primaryReprepare?: Reservation;
  bucket: "WORK" | "HISTORY";
  stateKind: "ACTIVE" | "WAITING_PREP" | "REPREPARE" | "COMPLETED" | "CLOSED";
  dispatchedKg: number;
  reservedRemainingKg: number;
  needReprepareKg: number;
  totalKg: number;
  nextExpiresAt: string;
  itemCount?: number;
  products: {
    key: string;
    name: string;
    quantityKg: number;
    dispatchedKg: number;
    lots: string[];
  }[];
}

interface Props {
  warehouseId: string;
  warehouseActive: boolean;
  busy: boolean;
  reservations: Reservation[];
  reservationsError: unknown;
  pendingOrders?: PendingWarehouseOrder[];
  accessibleWarehouses?: { id: string; name: string }[];
  locations: StorageLocation[];
  expiredPaidCount: number;
  onOpenReserveModal: (initialOrderCode?: string) => void;
  onSwitchWarehouse?: (warehouseId: string) => void;
  onQuickInbound?: () => void;
  onQuickHandover: (r: Reservation) => void;
  onCreateOutbound: (r: Reservation) => void;
  onReconcile: (r: Reservation) => void;
  onRelease: (r: Reservation) => void;
  onRejectOrder: (r: Reservation) => void;
  onRejectOpenOrder?: (orderId: number, orderLabel: string) => void;
}

export function WarehouseReservationsPanel({
  warehouseId,
  warehouseActive,
  busy,
  reservations,
  reservationsError,
  pendingOrders = [],
  accessibleWarehouses = [],
  locations,
  expiredPaidCount,
  onOpenReserveModal,
  onSwitchWarehouse,
  onQuickInbound,
  onQuickHandover,
  onCreateOutbound,
  onReconcile,
  onRelease,
  onRejectOrder,
  onRejectOpenOrder,
}: Props) {
  const [viewBucket, setViewBucket] = useState<"WORK" | "HISTORY">("WORK");
  const [workFilter, setWorkFilter] = useState<"ALL" | "ACTIVE" | "REPREPARE">("ALL");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const PAGE_SIZE = 10;

  const locationById = useMemo(
    () => new Map(locations.map((loc) => [loc.id, loc])),
    [locations]
  );

  const pendingByKey = useMemo(() => {
    const map = new Map<string, PendingWarehouseOrder>();
    for (const po of pendingOrders) {
      if (po.orderCode) map.set(`CODE:${po.orderCode}`, po);
      map.set(`ID:${po.id}`, po);
    }
    return map;
  }, [pendingOrders]);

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

  useEffect(() => {
    setPage(1);
    setOpenMenuKey(null);
  }, [warehouseId, viewBucket, workFilter, query]);

  useEffect(() => {
    if (!openMenuKey) return;
    const close = () => setOpenMenuKey(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openMenuKey]);

  const groups = useMemo<GroupedOrderReservation[]>(() => {
    const byOrder = new Map<string, Reservation[]>();
    for (const r of reservations) {
      const key = r.orderCode ? `CODE:${r.orderCode}` : `ID:${r.orderId}`;
      const list = byOrder.get(key) ?? [];
      list.push(r);
      byOrder.set(key, list);
    }

    const result: GroupedOrderReservation[] = [];
    for (const [key, list] of byOrder.entries()) {
      const sortedList = [...list].sort(
        (a, b) => new Date(b.expiresAt).getTime() - new Date(a.expiresAt).getTime()
      );
      const latest = sortedList[0];
      const activeReservations = sortedList.filter(
        (r) => r.status === "ACTIVE" || r.status === "PARTIALLY_CONSUMED"
      );
      const hasConsumed = sortedList.some((r) => r.status === "CONSUMED");
      const reprepareReservations = sortedList.filter((r) =>
        canReprepareReservation(r, hasConsumed)
      );
      const hasWork = activeReservations.length > 0 || reprepareReservations.length > 0;
      const allConsumed = sortedList.every((r) => r.status === "CONSUMED");
      const orderDelivered = (latest.orderStatus ?? "").toUpperCase() === "DELIVERED";
      const orderShippingDone =
        (latest.orderStatus ?? "").toUpperCase() === "SHIPPING" && hasConsumed;

      const stateKind: GroupedOrderReservation["stateKind"] =
        activeReservations.length > 0
          ? "ACTIVE"
          : reprepareReservations.length > 0
            ? "REPREPARE"
            : allConsumed || orderDelivered || orderShippingDone
              ? "COMPLETED"
              : "CLOSED";

      let dispatchedKg = 0;
      let reservedRemainingKg = 0;
      let needReprepareKg = 0;
      const productMap = new Map<
        string,
        { key: string; name: string; quantityKg: number; dispatchedKg: number; lots: string[] }
      >();

      for (const r of sortedList) {
        const isActive = r.status === "ACTIVE" || r.status === "PARTIALLY_CONSUMED";
        const isReprepare = canReprepareReservation(r, hasConsumed);
        const isStaleReleased =
          (r.status === "RELEASED" || r.status === "EXPIRED") &&
          !isReprepare &&
          hasConsumed;
        if (isStaleReleased) continue;
        for (const line of r.lines) {
          const disp = line.dispatchedKg ?? 0;
          const rem = Math.max(0, line.quantityKg - disp);
          dispatchedKg += disp;
          if (isActive) reservedRemainingKg += rem;
          else if (isReprepare) needReprepareKg += rem;

          const pKey = line.productId || line.productName || line.lotCode;
          const loc = locationById.get(line.locationId);
          const lotTag = loc ? `${line.lotCode} · ${loc.code}` : line.lotCode;
          const entry = productMap.get(pKey) ?? {
            key: pKey,
            name: line.productName || line.productId || line.lotCode,
            quantityKg: 0,
            dispatchedKg: 0,
            lots: [],
          };
          entry.quantityKg += line.quantityKg;
          entry.dispatchedKg += disp;
          if (lotTag && !entry.lots.includes(lotTag)) entry.lots.push(lotTag);
          productMap.set(pKey, entry);
        }
      }

      const totalKg = roundKg(dispatchedKg + reservedRemainingKg + needReprepareKg) ||
        roundKg(
          sortedList.reduce(
            (sum, r) => sum + r.lines.reduce((ls, l) => ls + l.quantityKg, 0),
            0
          )
        );

      result.push({
        key,
        orderId: latest.orderId,
        orderCode: latest.orderCode,
        orderLabel: latest.orderCode ? `#${latest.orderCode}` : `#${latest.orderId}`,
        orderStatus: latest.orderStatus,
        awaitingPayment: latest.orderStatus === "PENDING_PAYMENT",
        reservations: sortedList,
        activeReservations,
        reprepareReservations,
        primaryActive: activeReservations[0],
        primaryReprepare: reprepareReservations[0],
        bucket: hasWork ? "WORK" : "HISTORY",
        stateKind,
        dispatchedKg: roundKg(dispatchedKg),
        reservedRemainingKg: roundKg(reservedRemainingKg),
        needReprepareKg: roundKg(needReprepareKg),
        totalKg: roundKg(totalKg),
        nextExpiresAt:
          activeReservations[0]?.expiresAt ??
          reprepareReservations[0]?.expiresAt ??
          latest.expiresAt,
        products: [...productMap.values()],
      });
    }

    // Also include open unreserved pendingOrders that have stock at this warehouse
    const seenKeys = new Set(result.map((g) => g.key));
    for (const po of pendingOrders) {
      const key = po.orderCode ? `CODE:${po.orderCode}` : `ID:${po.id}`;
      if (seenKeys.has(key)) continue;
      if (po.preparationStatus !== "NOT_PREPARED") continue;
      if (po.stockAvailabilityHere === "NONE") continue;
      if ((po.status || "").toUpperCase() === "SHIPPING") continue;
      const prodNames = (po.productSummary || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      result.push({
        key,
        orderId: po.id,
        orderCode: po.orderCode,
        orderLabel: po.orderCode ? `#${po.orderCode}` : `#${po.id}`,
        orderStatus: po.status,
        awaitingPayment: (po.status || "").toUpperCase() === "PENDING_PAYMENT",
        reservations: [],
        activeReservations: [],
        reprepareReservations: [],
        bucket: "WORK",
        stateKind: "WAITING_PREP",
        dispatchedKg: 0,
        reservedRemainingKg: 0,
        needReprepareKg: 0,
        totalKg: 0,
        nextExpiresAt: po.createdAt || new Date().toISOString(),
        itemCount: po.itemCount,
        products: prodNames.map((name, idx) => ({
          key: `${key}-${idx}`,
          name,
          quantityKg: 0,
          dispatchedKg: 0,
          lots: po.lotCode ? [po.lotCode] : [],
        })),
      });
    }

    return result.sort((a, b) => {
      const rank = (k: GroupedOrderReservation["stateKind"]) =>
        k === "ACTIVE"
          ? 0
          : k === "WAITING_PREP"
            ? 1
            : k === "REPREPARE"
              ? 2
              : k === "COMPLETED"
                ? 3
                : 4;
      const diff = rank(a.stateKind) - rank(b.stateKind);
      if (diff !== 0) return diff;
      return new Date(b.nextExpiresAt).getTime() - new Date(a.nextExpiresAt).getTime();
    });
  }, [reservations, pendingOrders, locationById]);

  const kpis = useMemo(() => {
    const workGroups = groups.filter((g) => g.bucket === "WORK");
    const historyGroups = groups.filter((g) => g.bucket === "HISTORY");
    const activeOrders = workGroups.filter((g) => g.stateKind === "ACTIVE").length;
    const reprepareOrders = workGroups.filter(
      (g) => g.stateKind === "REPREPARE" || g.stateKind === "WAITING_PREP"
    ).length;
    const activeKg = roundKg(
      workGroups.reduce((sum, g) => sum + g.reservedRemainingKg, 0)
    );
    return {
      workCount: workGroups.length,
      historyCount: historyGroups.length,
      activeOrders,
      reprepareOrders,
      activeKg,
    };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = normalizeSearch(query);
    return groups.filter((g) => {
      if (g.bucket !== viewBucket) return false;
      if (viewBucket === "WORK" && workFilter !== "ALL") {
        if (workFilter === "REPREPARE") {
          if (g.stateKind !== "REPREPARE" && g.stateKind !== "WAITING_PREP") return false;
        } else if (g.stateKind !== workFilter) {
          return false;
        }
      }
      if (!q) return true;
      const haystack = normalizeSearch(
        [
          g.orderLabel,
          g.orderCode ?? "",
          String(g.orderId),
          g.orderStatus ?? "",
          ...g.reservations.map((r) => `${r.id} ${r.status}`),
          ...g.products.flatMap((p) => [p.name, ...p.lots]),
        ].join(" ")
      );
      return haystack.includes(q);
    });
  }, [groups, viewBucket, workFilter, query]);

  const totalPages = Math.max(1, Math.ceil(filteredGroups.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedGroups = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredGroups.slice(start, start + PAGE_SIZE);
  }, [filteredGroups, safePage]);

  return (
    <div className="space-y-3">
      {/* 4 clickable KPI cards */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setViewBucket("WORK");
            setWorkFilter("ACTIVE");
          }}
          className={`rounded-2xl border p-3 text-left transition ${
            viewBucket === "WORK" && workFilter === "ACTIVE"
              ? "border-[#166534] bg-emerald-50/70 ring-1 ring-[#166534]"
              : "border-[#E4DFD5] bg-white hover:border-[#166534]/50"
          }`}
        >
          <p className="text-[11px] font-semibold text-[#576B60]">Chờ xuất (Đang giữ)</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#166534]">
            {kpis.activeOrders}{" "}
            <span className="font-sans text-xs font-medium text-[#576B60]">đơn</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewBucket("WORK");
            setWorkFilter("REPREPARE");
          }}
          className={`rounded-2xl border p-3 text-left transition ${
            viewBucket === "WORK" && workFilter === "REPREPARE"
              ? "border-amber-500 bg-amber-50/80 ring-1 ring-amber-500"
              : "border-[#E4DFD5] bg-white hover:border-amber-400"
          }`}
        >
          <p className="text-[11px] font-semibold text-[#576B60]">Chờ chuẩn bị hàng</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-700">
            {kpis.reprepareOrders}{" "}
            <span className="font-sans text-xs font-medium text-[#576B60]">đơn</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewBucket("HISTORY");
            setWorkFilter("ALL");
          }}
          className={`rounded-2xl border p-3 text-left transition ${
            viewBucket === "HISTORY"
              ? "border-[#16261E] bg-[#F4F1EA] ring-1 ring-[#16261E]"
              : "border-[#E4DFD5] bg-white hover:border-[#576B60]"
          }`}
        >
          <p className="text-[11px] font-semibold text-[#576B60]">Lịch sử đã xong</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#16261E]">
            {kpis.historyCount}{" "}
            <span className="font-sans text-xs font-medium text-[#576B60]">đơn</span>
          </p>
        </button>

        <div className="rounded-2xl border border-[#E4DFD5] bg-white p-3">
          <p className="text-[11px] font-semibold text-[#576B60]">Tổng kg đang giữ</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#16261E]">
            {quantity(kpis.activeKg)}{" "}
            <span className="font-sans text-xs font-medium text-[#576B60]">kg</span>
          </p>
        </div>
      </div>

      {/* Toolbar: Work vs History tabs + Search + Primary CTA */}
      <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setViewBucket("WORK");
                setWorkFilter("ALL");
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-semibold transition ${
                viewBucket === "WORK"
                  ? "bg-white text-[#166534] shadow-2xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              }`}
            >
              <span>Cần xử lý</span>
              <span className="rounded-full bg-emerald-100 px-1.5 font-mono text-[10px] font-bold text-[#166534]">
                {kpis.workCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewBucket("HISTORY");
                setWorkFilter("ALL");
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-semibold transition ${
                viewBucket === "HISTORY"
                  ? "bg-white text-[#16261E] shadow-2xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              }`}
            >
              <span>Lịch sử đã xong</span>
              <span className="rounded-full bg-[#E4DFD5] px-1.5 font-mono text-[10px] font-bold text-[#16261E]">
                {kpis.historyCount}
              </span>
            </button>
          </div>

          <Button size="sm" className="h-8 text-xs" onClick={() => onOpenReserveModal()}>
            + Chuẩn bị hàng cho đơn
          </Button>

          {expiredPaidCount > 0 && (
            <button
              type="button"
              onClick={() => onOpenReserveModal()}
              className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              {expiredPaidCount} đơn đã thanh toán cần giữ lại
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#576B60]"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm mã đơn, sản phẩm, lô, kệ…"
              className="h-8 w-60 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] pl-8 pr-7 text-xs text-[#16261E] outline-none focus:border-[#166534] focus:bg-white sm:w-64"
            />
            {query && (
              <button
                type="button"
                aria-label="Xóa từ khóa"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#576B60] hover:bg-[#EFECE4] hover:text-[#16261E]"
              >
                <X size={12} />
              </button>
            )}
          </div>
          {(query || workFilter !== "ALL") && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setWorkFilter("ALL");
              }}
              className="text-[11px] font-semibold text-[#166534] hover:underline"
            >
              Xóa lọc
            </button>
          )}
        </div>
      </div>

      <ErrorNotice error={reservationsError} />

      {/* Unified 5-column Order-centric table */}
      <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                <th className="px-4 py-3">Đơn hàng</th>
                <th className="px-4 py-3">Mặt hàng &amp; Lô / Kệ</th>
                <th className="px-4 py-3">Tiến độ xuất</th>
                <th className="px-4 py-3">Trạng thái &amp; Hạn giữ</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {pagedGroups.map((g) => {
                const progressPct =
                  g.totalKg > 0 ? Math.min(100, Math.round((g.dispatchedKg / g.totalKg) * 100)) : 0;
                const reservedPct =
                  g.totalKg > 0
                    ? Math.min(100 - progressPct, Math.round((g.reservedRemainingKg / g.totalKg) * 100))
                    : 0;
                const isExpanded = expandedKey === g.key;
                const activeRes = g.primaryActive;

                return (
                  <Fragment key={g.key}>
                    <tr className="transition hover:bg-[#FBF9F5]">
                      {/* Col 1: Order */}
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-bold text-[#16261E]">
                            {g.orderLabel}
                          </span>
                          {g.reservations.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setExpandedKey(isExpanded ? null : g.key)}
                              className="inline-flex items-center gap-0.5 rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                            >
                              {g.reservations.length} lượt
                              <ChevronDown
                                size={10}
                                className={`transition-transform ${isExpanded ? "rotate-180" : ""}`}
                              />
                            </button>
                          )}
                        </div>
                        {g.orderStatus && (
                          <span
                            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              g.awaitingPayment
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-50 text-[#166534]"
                            }`}
                          >
                            {ORDER_STATUS_LABELS[g.orderStatus.toUpperCase()] ?? g.orderStatus}
                          </span>
                        )}
                      </td>

                      {/* Col 2: Products & Lots/Shelves */}
                      <td className="px-4 py-3 align-top">
                        <div className="space-y-1.5">
                          {g.products.map((p) => (
                            <div key={p.key} className="space-y-0.5">
                              <p className="flex items-center gap-1.5 font-medium text-[#16261E]">
                                <Package size={12} className="shrink-0 text-[#576B60]" />
                                <span className="line-clamp-1" title={p.name}>
                                  {p.name}
                                </span>
                                {p.quantityKg > 0 && (
                                  <span className="shrink-0 font-mono text-[11px] font-bold text-[#166534]">
                                    {quantity(p.quantityKg)} kg
                                  </span>
                                )}
                              </p>
                              {p.lots.length > 0 && (
                                <div className="flex flex-wrap gap-1 pl-4">
                                  {p.lots.slice(0, 3).map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded border border-[#E4DFD5] bg-[#FBF9F5] px-1.5 py-0.2 font-mono text-[10px] text-[#576B60]"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                  {p.lots.length > 3 && (
                                    <span className="font-mono text-[10px] text-[#576B60]">
                                      +{p.lots.length - 3}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Col 3: Dispatch Progress */}
                      <td className="px-4 py-3 align-top">
                        {g.stateKind === "WAITING_PREP" ? (
                          <div className="space-y-1 text-[11px]">
                            <span className="font-semibold text-[#16261E]">
                              {g.itemCount ?? g.products.length} món chờ soạn
                            </span>
                            <p className="text-[10px] text-[#166534]">
                              Kho này có tồn sẵn sàng
                            </p>
                          </div>
                        ) : (
                          <div className="w-36 space-y-1">
                            <div className="flex items-baseline justify-between font-mono text-[11px]">
                              <span className="font-bold text-[#166534]">
                                {quantity(g.dispatchedKg)} kg
                              </span>
                              <span className="text-[#576B60]">/ {quantity(g.totalKg)} kg</span>
                            </div>
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                              <div
                                className="bg-[#166534] transition-all"
                                style={{ width: `${progressPct}%` }}
                              />
                              <div
                                className="bg-amber-400 transition-all"
                                style={{ width: `${reservedPct}%` }}
                              />
                            </div>
                            <p className="text-[10px] text-[#576B60]">
                              {g.reservedRemainingKg > 0
                                ? `Đang giữ ${quantity(g.reservedRemainingKg)} kg chờ xuất`
                                : g.needReprepareKg > 0
                                  ? `Còn ${quantity(g.needReprepareKg)} kg chưa xuất`
                                  : "Đã xuất đủ"}
                            </p>
                          </div>
                        )}
                      </td>

                      {/* Col 4: Unified Status & Expiry */}
                      <td className="px-4 py-3 align-top">
                        <div className="space-y-1">
                          {g.stateKind === "ACTIVE" ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-[#166534]">
                              <Truck size={11} />
                              Đang giữ · chờ xuất
                            </span>
                          ) : g.stateKind === "WAITING_PREP" ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-900">
                              <Package size={10} />
                              Chờ chuẩn bị hàng
                            </span>
                          ) : g.stateKind === "REPREPARE" ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                              <RefreshCw size={10} />
                              Cần chuẩn bị lại
                            </span>
                          ) : g.stateKind === "COMPLETED" ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-[#166534]">
                              <CheckCircle2 size={11} />
                              Đã hoàn tất
                            </span>
                          ) : (
                            <span className="inline-flex whitespace-nowrap rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2.5 py-0.5 text-[10px] font-semibold text-[#576B60]">
                              Đã đóng / Giải phóng
                            </span>
                          )}
                          <p className="flex items-center gap-1 text-[10px] text-[#576B60]">
                            <Clock size={10} />
                            {time(g.nextExpiresAt)}
                          </p>
                        </div>
                      </td>

                      {/* Col 5: Single Primary CTA + Overflow Menu */}
                      <td className="px-4 py-3 text-right align-top">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {activeRes ? (
                            <>
                              <Button
                                size="sm"
                                className="h-8 whitespace-nowrap px-3 text-xs"
                                disabled={busy || g.awaitingPayment || !warehouseActive}
                                title={
                                  g.awaitingPayment
                                    ? "Đơn chưa thanh toán"
                                    : "Xuất kho & bàn giao ngay cho chuyến vận chuyển"
                                }
                                onClick={() => onQuickHandover(activeRes)}
                              >
                                Xuất &amp; Bàn giao
                              </Button>
                              <div className="relative">
                                <button
                                  type="button"
                                  aria-label="Thêm thao tác"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuKey(openMenuKey === g.key ? null : g.key);
                                  }}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E4DFD5] bg-white text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                                >
                                  <MoreHorizontal size={15} />
                                </button>
                                {openMenuKey === g.key && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute right-0 top-9 z-30 w-48 rounded-xl border border-[#E4DFD5] bg-white p-1.5 text-left text-xs shadow-lg"
                                  >
                                    <button
                                      type="button"
                                      disabled={busy || g.awaitingPayment || !warehouseActive}
                                      onClick={() => {
                                        setOpenMenuKey(null);
                                        onCreateOutbound(activeRes);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 font-medium text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                                    >
                                      Lập phiếu xuất từng phần
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setOpenMenuKey(null);
                                        onReconcile(activeRes);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 font-medium text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                                    >
                                      Phân bổ lại lô
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setOpenMenuKey(null);
                                        onRelease(activeRes);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 font-medium text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                                    >
                                      Giải phóng giữ hàng
                                    </button>
                                    <div className="my-1 border-t border-[#EFECE4]" />
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setOpenMenuKey(null);
                                        onRejectOrder(activeRes);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                                    >
                                      Từ chối / Hủy đơn
                                    </button>
                                  </div>
                                )}
                              </div>
                            </>
                          ) : g.stateKind === "REPREPARE" || g.stateKind === "WAITING_PREP" ? (() => {
                            const pendingInfo =
                              (g.orderCode ? pendingByKey.get(`CODE:${g.orderCode}`) : undefined) ??
                              pendingByKey.get(`ID:${g.orderId}`);
                            const noStockHere = pendingInfo?.stockAvailabilityHere === "NONE";
                            const targetWh = findAccessibleWarehouseByNames(
                              pendingInfo?.suggestedWarehouses
                            );
                            if (noStockHere) {
                              return (
                                <div className="flex flex-col items-end gap-1">
                                  <span className="whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                    Kho này hết tồn / quá hạn
                                  </span>
                                  <div className="flex flex-wrap justify-end gap-1">
                                    {targetWh && onSwitchWarehouse && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        className="h-7 whitespace-nowrap border-sky-200 bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                                        onClick={() => onSwitchWarehouse(targetWh.id)}
                                      >
                                        Mở {targetWh.name} →
                                      </Button>
                                    )}
                                    {onQuickInbound && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        className="h-7 whitespace-nowrap px-2.5 text-[11px]"
                                        disabled={busy || !warehouseActive}
                                        onClick={onQuickInbound}
                                      >
                                        Nhập lô mới
                                      </Button>
                                    )}
                                    {onRejectOpenOrder && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        className="h-7 whitespace-nowrap border-rose-200 px-2.5 text-[11px] text-rose-700 hover:bg-rose-50"
                                        disabled={busy}
                                        onClick={() =>
                                          onRejectOpenOrder(g.orderId, g.orderLabel)
                                        }
                                      >
                                        Hủy đơn
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              );
                            }
                            return (
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  className="h-8 whitespace-nowrap bg-amber-600 px-3 text-xs text-white hover:bg-amber-700"
                                  disabled={busy || !warehouseActive}
                                  title="Mở bảng xem trước lô & kệ lấy hàng trước khi giữ hàng"
                                  onClick={() =>
                                    onOpenReserveModal(g.orderCode || String(g.orderId))
                                  }
                                >
                                  Xem lô &amp; Chuẩn bị
                                </Button>
                                {onRejectOpenOrder && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    className="h-8 whitespace-nowrap border-rose-200 px-2.5 text-xs text-rose-700 hover:bg-rose-50"
                                    disabled={busy}
                                    title="Hủy đơn do thiếu hàng & thông báo cho khách hàng"
                                    onClick={() =>
                                      onRejectOpenOrder(g.orderId, g.orderLabel)
                                    }
                                  >
                                    Hủy đơn
                                  </Button>
                                )}
                              </div>
                            );
                          })() : (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-[#576B60]">
                              <CheckCircle2 size={13} className="text-[#166534]" />
                              Hoàn tất
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Expandable sub-rows showing historical rounds for this order */}
                    {isExpanded && (
                      <tr key={`${g.key}-rounds`} className="bg-[#FBF9F5]">
                        <td colSpan={5} className="px-6 py-3">
                          <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                            Chi tiết {g.reservations.length} lượt giữ hàng của đơn {g.orderLabel}
                          </p>
                          <div className="space-y-1.5">
                            {g.reservations.map((r) => {
                              const disp = roundKg(
                                r.lines.reduce((s, l) => s + (l.dispatchedKg ?? 0), 0)
                              );
                              const total = roundKg(
                                r.lines.reduce((s, l) => s + l.quantityKg, 0)
                              );
                              return (
                                <div
                                  key={r.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD5] bg-white px-3 py-2 text-[11px]"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-[#576B60]">
                                      #{r.id.slice(0, 8)}
                                    </span>
                                    <StatusBadge value={r.status} />
                                    <span className="text-[#576B60]">
                                      {r.lines
                                        .map((l) => `${l.productName || l.lotCode} (${quantity(l.quantityKg)} kg)`)
                                        .join(", ")}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-3 font-mono">
                                    <span className="text-[#166534]">
                                      Đã xuất {quantity(disp)} / {quantity(total)} kg
                                    </span>
                                    <span className="text-[10px] text-[#576B60]">
                                      {time(r.expiresAt)}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredGroups.length === 0 ? (
          <div className="space-y-2 p-8 text-center text-xs text-[#576B60]">
            <p>
              {viewBucket === "WORK" && !query
                ? "Tuyệt vời! Kho này hiện không còn đơn nào chờ xuất hay cần chuẩn bị lại."
                : "Không tìm thấy đơn hàng nào khớp bộ lọc."}
            </p>
            {viewBucket === "WORK" && kpis.historyCount > 0 && !query && (
              <Button
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                onClick={() => setViewBucket("HISTORY")}
              >
                Xem {kpis.historyCount} đơn trong Lịch sử đã xong
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] bg-[#FBF9F5] px-4 py-2 text-[11px] text-[#576B60]">
            <span>
              Hiển thị{" "}
              <strong className="font-mono text-[#16261E]">
                {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredGroups.length)}
              </strong>{" "}
              / <strong className="font-mono text-[#16261E]">{filteredGroups.length}</strong> đơn
            </span>
            {totalPages > 1 && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[#E4DFD5] bg-white px-2 font-semibold text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                >
                  <ChevronLeft size={13} />
                  Trước
                </button>
                <span className="px-2 font-mono font-semibold text-[#16261E]">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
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
    </div>
  );
}
