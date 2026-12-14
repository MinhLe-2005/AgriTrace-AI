"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpDown,
  ArrowUpFromLine,
  Check,
  Clock,
  Eye,
  GripVertical,
  Layers,
  MapPin,
  Minus,
  Package,
  RefreshCw,
  Search,
  Table as TableIcon,
  Thermometer,
  X,
} from "lucide-react";
import { warehouseHeatmapService as service } from "@/services/warehouse-heatmap.service";
import { warehouseService } from "@/services/warehouse.service";
import { cn } from "@/utils/cn";
import { getApiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { toast } from "@/stores/toast-store";
import { WarehouseErrorNotice } from "./warehouse-utils";
import type { WarehouseLiveStatus } from "./use-warehouse-live";
import type {
  HeatmapCell,
  HeatmapSignal,
  HeatmapState,
  LocationCoordinates,
} from "@/types/warehouse-heatmap";

const quantity = (n: number) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(n);
const time = (s: string) =>
  new Date(s).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const date = (s: string) => s.split("-").reverse().join("/");

const colors: Record<HeatmapState, string> = {
  GOOD: "border-emerald-200/90 bg-emerald-50/60 text-[#16261E]",
  WARNING: "border-amber-300/90 bg-amber-50/75 text-[#16261E]",
  DANGER: "border-rose-300/90 bg-rose-50/80 text-[#16261E]",
  UNKNOWN: "border-[#D7D2C6] bg-[#F4F1EA]/90 text-[#16261E]",
  EMPTY: "border-[#E4DFD5] bg-white text-[#16261E]",
};

const metricColors: Record<HeatmapState, string> = {
  GOOD: "text-[#166534]",
  WARNING: "text-amber-700",
  DANGER: "text-rose-700",
  UNKNOWN: "text-[#576B60]",
  EMPTY: "text-[#576B60]",
};

const badgeColors: Record<HeatmapState, string> = {
  GOOD: "border-emerald-200 bg-emerald-50 text-[#166534]",
  WARNING: "border-amber-300 bg-amber-50 text-amber-800",
  DANGER: "border-rose-300 bg-rose-50 text-rose-800",
  UNKNOWN: "border-[#D7D2C6] bg-[#F4F1EA] text-[#576B60]",
  EMPTY: "border-[#E4DFD5] bg-white text-[#576B60]",
};

const barColors: Record<HeatmapState, string> = {
  GOOD: "bg-[#166534]",
  WARNING: "bg-[#D97706]",
  DANGER: "bg-[#DC2626]",
  UNKNOWN: "bg-[#8B978E]",
  EMPTY: "bg-[#D7D2C6]",
};

const icons = {
  GOOD: Check,
  WARNING: Clock,
  DANGER: AlertTriangle,
  UNKNOWN: Minus,
  EMPTY: Package,
};

const layers = {
  overall: "Tổng quan",
  capacity: "Sức chứa",
  expiry: "Hạn dùng",
  temperature: "Nhiệt độ",
} as const;

type Layer = keyof typeof layers;
type ViewMode = "table" | "zones" | "2d";

function Signal({ signal }: { signal: HeatmapSignal }) {
  const Icon = icons[signal.state];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        badgeColors[signal.state]
      )}
    >
      <Icon size={11} aria-hidden="true" />
      {signal.label}
    </span>
  );
}

function ShelfDrawer({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex justify-end"
    >
      <button
        type="button"
        aria-label="Đóng chi tiết kệ"
        className="absolute inset-0 cursor-default bg-[#16261E]/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col rounded-l-2xl border-l border-[#E4DFD5] bg-[#FBF9F5] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#E4DFD5] bg-white px-5 py-4 rounded-tl-2xl">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[#16261E]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#576B60]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-[#576B60] transition hover:bg-[#F4F1EA] hover:text-[#16261E]"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

function Shelf({
  cell,
  layer,
  highlighted,
  dimmed,
  busy,
  canOperate,
  onDragStart,
  open,
}: {
  cell: HeatmapCell;
  layer: Layer;
  highlighted: boolean;
  dimmed: boolean;
  busy: boolean;
  canOperate: boolean;
  onDragStart: () => void;
  open: () => void;
}) {
  const signal = cell[layer];
  const Icon = icons[signal.state];
  const fillPct = Math.min(100, Math.max(0, cell.occupancyPercent));

  return (
    <div
      draggable={canOperate && !busy}
      onDragStart={(e) => {
        if (!canOperate) return;
        e.dataTransfer.setData("text/plain", cell.locationId);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      className="group relative"
    >
      <button
        type="button"
        onClick={open}
        aria-label={`${cell.code}, ${signal.label}, ${quantity(cell.quantityKg)} kg`}
        className={cn(
          "relative flex min-h-32 w-full flex-col justify-between rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#166534]",
          colors[signal.state],
          "shadow-2xs hover:-translate-y-0.5 hover:shadow-md",
          highlighted && "ring-2 ring-[#166534] ring-offset-2",
          dimmed && "opacity-30"
        )}
      >
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              {canOperate && (
                <GripVertical
                  size={13}
                  className="shrink-0 text-[#576B60] opacity-35 transition-opacity group-hover:opacity-80"
                  aria-hidden="true"
                />
              )}
              <span className="truncate font-mono text-sm font-bold tracking-tight text-[#16261E]">
                {cell.code}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {cell.zoneCode && (
                <span
                  className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                  style={{ backgroundColor: cell.zoneColorHex || "#166534" }}
                >
                  {cell.zoneCode}
                </span>
              )}
              {cell.layout && (
                <span className="rounded border border-[#E4DFD5] bg-white/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#576B60]">
                  H{cell.layout.row}·C{cell.layout.column}·T{cell.layout.level}
                </span>
              )}
            </div>
          </div>
          <span
            className={cn(
              "inline-flex size-6 shrink-0 items-center justify-center rounded-full border bg-white/90",
              signal.state === "DANGER"
                ? "border-rose-200 text-rose-700"
                : signal.state === "WARNING"
                  ? "border-amber-200 text-amber-700"
                  : signal.state === "GOOD"
                    ? "border-emerald-200 text-[#166534]"
                    : "border-[#E4DFD5] text-[#576B60]"
            )}
          >
            <Icon size={13} aria-hidden="true" />
          </span>
        </div>

        <div className="my-2">
          <p
            className={cn(
              "font-mono text-xl font-bold tracking-tight tabular-nums",
              metricColors[signal.state]
            )}
          >
            {layer === "temperature"
              ? cell.reading?.fresh
                ? `${quantity(cell.reading.temperature)} °C`
                : "—"
              : layer === "expiry"
                ? cell.earliestExpiry
                  ? date(cell.earliestExpiry)
                  : "Trống"
                : `${quantity(cell.occupancyPercent)}%`}
          </p>
          <p className="mt-0.5 truncate text-[11px] font-medium text-[#576B60]">
            {quantity(cell.quantityKg)} / {quantity(cell.capacityKg)} kg ·{" "}
            {cell.lots.length} lô
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#16261E]/10">
            <div
              className={cn("h-full rounded-full transition-all", barColors[signal.state])}
              style={{ width: `${fillPct}%` }}
            />
          </div>
          {(cell.heldKg > 0 || !cell.active) && (
            <div className="flex flex-wrap gap-1 text-[10px] font-semibold">
              {cell.heldKg > 0 && (
                <span className="rounded-full border border-rose-200 bg-white/95 px-1.5 py-0.5 text-rose-700">
                  Cách ly {quantity(cell.heldKg)} kg
                </span>
              )}
              {!cell.active && (
                <span className="rounded-full border border-[#E4DFD5] bg-white/95 px-1.5 py-0.5 text-[#576B60]">
                  Tạm ngưng
                </span>
              )}
            </div>
          )}
        </div>
      </button>

      {/* Quick hover preview */}
      <div className="pointer-events-none invisible absolute left-1/2 top-full z-30 mt-2 w-60 -translate-x-1/2 rounded-xl border border-[#E4DFD5] bg-white p-3 text-xs text-[#16261E] opacity-0 shadow-lg transition-all group-hover:visible group-hover:opacity-100">
        <p className="font-bold text-[#16261E]">
          {cell.code} · {cell.name}
        </p>
        <p className="mt-0.5 text-[11px] text-[#576B60]">
          {signal.label}
          {cell.reading?.fresh ? ` · ${quantity(cell.reading.temperature)}°C` : ""}
        </p>
        {cell.lots.length > 0 ? (
          <ul className="mt-2 space-y-1 border-t border-[#EFECE4] pt-1.5 text-[11px]">
            {cell.lots.slice(0, 3).map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-mono font-medium">{l.lotCode}</span>
                <span className="shrink-0 font-mono text-[#576B60]">
                  {quantity(l.quantityKg)} kg
                </span>
              </li>
            ))}
            {cell.lots.length > 3 && (
              <li className="text-[10px] text-[#576B60]">
                +{cell.lots.length - 3} lô khác
              </li>
            )}
          </ul>
        ) : (
          <p className="mt-1.5 text-[11px] text-[#576B60]">Kệ trống</p>
        )}
      </div>
    </div>
  );
}

export function WarehouseHeatmapPanel({
  warehouseId,
  liveStatus,
  canOperate = true,
  onQuickDocument,
  onViewAlerts,
}: {
  warehouseId: string;
  liveStatus?: WarehouseLiveStatus;
  canOperate?: boolean;
  onQuickDocument?: (
    type: "OUTBOUND" | "TRANSFER",
    lotId: string,
    locationId: string
  ) => void;
  onViewAlerts?: () => void;
}) {
  const client = useQueryClient();
  const [layer, setLayer] = useState<Layer>("overall");
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [stateFilter, setStateFilter] = useState<"ALL" | HeatmapState>("ALL");
  const [quickFilter, setQuickFilter] = useState<"NONE" | "EXPIRING_SOON" | "EMPTY_SHELF">("NONE");
  const [tableSortKey, setTableSortKey] = useState<
    "state" | "code" | "expiry" | "occupancy" | "temperature"
  >("state");
  const [tableSortDir, setTableSortDir] = useState<"asc" | "desc">("asc");
  const [level, setLevel] = useState(1);
  const [search, setSearch] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const debouncedSearch = useDebouncedValue(search, 200);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draggedLocationId, setDraggedLocationId] = useState<string | null>(null);
  const [dragTargetKey, setDragTargetKey] = useState<string | null>(null);

  const [edit, setEdit] = useState<
    (LocationCoordinates & { locationId: string }) | null
  >(null);
  const [editMode, setEditMode] = useState<"select" | "create">("select");
  const [newLocation, setNewLocation] = useState({
    code: "",
    name: "",
    zoneId: "",
    capacityTons: 0.5,
    tempTargetC: 1.2,
    humidityTarget: 85,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [inspectLot, setInspectLot] = useState<{
    id: string;
    lotCode: string;
    held: boolean;
  } | null>(null);
  const [inspectNote, setInspectNote] = useState("");

  const map = useQuery({
    queryKey: ["warehouse", warehouseId, "heatmap"],
    queryFn: () => service.map(warehouseId),
    retry: false,
    refetchInterval: liveStatus === "connected" ? false : 30000,
  });

  const warehouseZones = useQuery({
    queryKey: ["warehouse", warehouseId, "zones"],
    queryFn: () => warehouseService.zones(warehouseId),
    retry: false,
  });

  const cells = map.data?.cells ?? [];
  const uniqueZones = Array.from(
    new Map(
      cells
        .filter((c) => c.zoneId && c.zoneCode)
        .map((c) => [
          c.zoneId!,
          {
            id: c.zoneId!,
            code: c.zoneCode!,
            name: c.zoneName ?? c.zoneCode!,
            colorHex: c.zoneColorHex ?? "#0f766e",
          },
        ])
    ).values()
  );
  const selected = cells.find((c) => c.locationId === selectedId);
  const levelCounts = new Map<number, number>();
  for (const c of cells) {
    if (c.layout) {
      levelCounts.set(c.layout.level, (levelCounts.get(c.layout.level) ?? 0) + 1);
    }
  }
  const activeLevels = Array.from(levelCounts.keys()).sort((a, b) => a - b);
  const placed = cells.filter((c) => c.layout?.level === level);
  const unplaced = cells.filter((c) => !c.layout);
  const rows = Math.max(3, ...placed.map((c) => c.layout!.row));
  const columns = Math.max(4, ...placed.map((c) => c.layout!.column));
  const grid = new Map(
    placed.map((c) => [`${c.layout!.row}:${c.layout!.column}`, c])
  );

  const searchTerm = debouncedSearch.trim().toLocaleLowerCase("vi");
  const expiryWarnDays = map.data?.expiryWarningDays ?? 3;
  const isExpiringSoon = (c: HeatmapCell) => {
    if (c.expiry.state === "WARNING" || c.expiry.state === "DANGER") return true;
    if (!c.earliestExpiry) return false;
    const ms = new Date(c.earliestExpiry).getTime() - Date.now();
    return Number.isFinite(ms) && ms <= expiryWarnDays * 86_400_000;
  };
  const isEmptyShelf = (c: HeatmapCell) => c.quantityKg <= 0 && c.lots.length === 0;
  const expiringSoonCount = cells.filter(isExpiringSoon).length;
  const emptyShelfCount = cells.filter(isEmptyShelf).length;

  const matchesZone = (c: HeatmapCell) =>
    zoneFilter === "ALL"
      ? true
      : zoneFilter === "UNASSIGNED"
        ? !c.zoneId
        : c.zoneId === zoneFilter;
  const matchesState = (c: HeatmapCell) =>
    stateFilter === "ALL" ? true : c[layer].state === stateFilter;
  const matchesQuick = (c: HeatmapCell) =>
    quickFilter === "NONE"
      ? true
      : quickFilter === "EXPIRING_SOON"
        ? isExpiringSoon(c)
        : isEmptyShelf(c);
  const matches = (c: HeatmapCell) =>
    matchesZone(c) &&
    matchesState(c) &&
    matchesQuick(c) &&
    (!searchTerm ||
      [
        c.code,
        c.name,
        c.zoneCode ?? "",
        c.zoneName ?? "",
        ...c.lots.flatMap((l) => [l.lotCode, l.productName ?? "", l.productId]),
      ]
        .join(" ")
        .toLocaleLowerCase("vi")
        .includes(searchTerm));

  const toggleTableSort = (
    key: "state" | "code" | "expiry" | "occupancy" | "temperature"
  ) => {
    if (tableSortKey === key) {
      setTableSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setTableSortKey(key);
      setTableSortDir(key === "occupancy" ? "desc" : "asc");
    }
  };

  async function mutate(operation: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await operation();
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "heatmap"],
      });
      toast.success(message);
      return true;
    } catch (e) {
      const msg = getApiErrorMessage(e);
      setError(msg);
      toast.error(msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startEdit(c: HeatmapCell) {
    setSelectedId(null);
    setError("");
    setEditMode("select");
    setEdit({
      locationId: c.locationId,
      row: c.layout?.row ?? 1,
      column: c.layout?.column ?? 1,
      level: c.layout?.level ?? level,
    });
  }

  async function handleDropCell(targetRow: number, targetCol: number, droppedId: string) {
    setDragTargetKey(null);
    setDraggedLocationId(null);
    if (!canOperate || !droppedId || busy) return;
    if (grid.has(`${targetRow}:${targetCol}`)) return;
    await mutate(
      () =>
        service.place(warehouseId, droppedId, {
          row: targetRow,
          column: targetCol,
          level,
        }),
      `Đã chuyển kệ sang Hàng ${targetRow}, Cột ${targetCol}, Tầng ${level}.`
    );
  }

  const legends: [HeatmapState, string][] =
    layer === "capacity"
      ? [
          ["GOOD", "< 70%"],
          ["WARNING", "70–100%"],
          ["DANGER", "> 100%"],
          ["EMPTY", "Trống"],
        ]
      : layer === "expiry"
        ? [
            ["GOOD", "An toàn"],
            ["WARNING", `≤ ${map.data?.expiryWarningDays ?? 3} ngày`],
            ["DANGER", "Quá hạn"],
            ["EMPTY", "Trống"],
          ]
        : layer === "temperature"
          ? [
              ["GOOD", "Trong ngưỡng"],
              ["WARNING", "Lệch nhẹ"],
              ["DANGER", "Vượt ngưỡng"],
              ["UNKNOWN", "Thiếu số đo"],
            ]
          : [
              ["GOOD", "Ổn định"],
              ["WARNING", "Theo dõi"],
              ["DANGER", "Cần xử lý"],
              ["UNKNOWN", "Thiếu số đo"],
              ["EMPTY", "Trống"],
            ];

  const sortedSelectedLots = selected
    ? [...selected.lots].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
    : [];
  const dangerShelfCount = cells.filter((c) => c.overall.state === "DANGER").length;
  const missingReadingCount = cells.filter((c) => c.temperature.state === "UNKNOWN").length;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#16261E]">
          <span className="flex size-8 items-center justify-center rounded-xl border border-emerald-200/80 bg-emerald-50 text-[#166534]">
            <MapPin size={17} />
          </span>
          Danh sách kệ &amp; sơ đồ kho
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition",
                viewMode === "table"
                  ? "bg-white text-[#166534] shadow-2xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              )}
            >
              <TableIcon size={13} />
              Bảng kệ
            </button>
            <button
              type="button"
              onClick={() => setViewMode("zones")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition",
                viewMode === "zones"
                  ? "bg-white text-[#166534] shadow-2xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              )}
            >
              <MapPin size={13} />
              Theo khu vực
            </button>
            <button
              type="button"
              onClick={() => setViewMode("2d")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition",
                viewMode === "2d"
                  ? "bg-white text-[#166534] shadow-2xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              )}
            >
              <Layers size={13} />
              Sơ đồ 2D
            </button>
          </div>

          <Button
            size="sm"
            variant="secondary"
            className="rounded-xl"
            onClick={() => void map.refetch()}
            disabled={map.isFetching}
          >
            <RefreshCw size={14} className={map.isFetching ? "animate-spin" : ""} />
            Làm mới
          </Button>
        </div>
      </div>

      <WarehouseErrorNotice error={map.error} />
      {map.isPending && (
        <div role="status" className="h-64 animate-pulse rounded-2xl border border-[#E4DFD5] bg-white" />
      )}

      {map.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              {
                label: "Đã xếp sơ đồ",
                value: `${cells.length - unplaced.length} / ${cells.length} kệ`,
                tone: "text-[#16261E]",
              },
              {
                label: "Tồn trên kệ",
                value: `${quantity(cells.reduce((s, c) => s + c.quantityKg, 0))} kg`,
                tone: "text-[#166534]",
              },
              {
                label: "Kệ cần xử lý",
                value: `${dangerShelfCount} kệ`,
                tone: dangerShelfCount > 0 ? "text-rose-700" : "text-[#16261E]",
              },
              {
                label: "Thiếu số đo",
                value: `${missingReadingCount} kệ`,
                tone: missingReadingCount > 0 ? "text-amber-700" : "text-[#16261E]",
              },
            ].map(({ label, value, tone }) => (
              <div
                key={label}
                className="rounded-2xl border border-[#E4DFD5] bg-white px-4 py-3 shadow-2xs"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#576B60]">
                  {label}
                </p>
                <p className={cn("mt-1 font-mono text-lg font-bold tabular-nums", tone)}>
                  {value}
                </p>
              </div>
            ))}
          </div>

          <div className="space-y-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="min-w-[132px] space-y-1 text-[11px] font-semibold text-[#576B60]">
                <span>Lớp màu</span>
                <Select
                  aria-label="Lớp màu"
                  className="h-9 text-xs"
                  value={layer}
                  onChange={(e) => setLayer(e.target.value as Layer)}
                >
                  {Object.entries(layers).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              {viewMode === "2d" && (
                <label className="min-w-[120px] space-y-1 text-[11px] font-semibold text-[#576B60]">
                  <span>Tầng kệ</span>
                  <Select
                    aria-label="Tầng"
                    className="h-9 text-xs"
                    value={level}
                    onChange={(e) => setLevel(Number(e.target.value))}
                  >
                    {Array.from({ length: 10 }, (_, i) => {
                      const lv = i + 1;
                      const count = levelCounts.get(lv) ?? 0;
                      return (
                        <option key={lv} value={lv}>
                          {count > 0 ? `Tầng ${lv} (${count})` : `Tầng ${lv}`}
                        </option>
                      );
                    })}
                  </Select>
                </label>
              )}
              <label className="min-w-52 flex-1 space-y-1 text-[11px] font-semibold text-[#576B60]">
                <span>Tìm kiếm</span>
                <div className="relative">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#576B60]"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Tìm kệ hoặc lô"
                    className="h-9 pl-9 text-xs"
                    placeholder="Mã kệ, khu vực, mã lô, nông sản…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </label>
            </div>

            {uniqueZones.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F4F1EA] pt-2.5">
                <button
                  type="button"
                  onClick={() => setZoneFilter("ALL")}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                    zoneFilter === "ALL"
                      ? "border-[#166534] bg-[#166534] text-white"
                      : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                  )}
                >
                  Tất cả ({cells.length})
                </button>
                {uniqueZones.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => setZoneFilter(zoneFilter === z.id ? "ALL" : z.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                      zoneFilter === z.id
                        ? "border-transparent text-white shadow-2xs"
                        : "border-[#E4DFD5] bg-[#FBF9F5] text-[#16261E] hover:bg-[#F4F1EA]"
                    )}
                    style={zoneFilter === z.id ? { backgroundColor: z.colorHex } : undefined}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: zoneFilter === z.id ? "#ffffff" : z.colorHex }}
                    />
                    {z.code} · {z.name}
                  </button>
                ))}
                {cells.some((c) => !c.zoneId) && (
                  <button
                    type="button"
                    onClick={() => setZoneFilter(zoneFilter === "UNASSIGNED" ? "ALL" : "UNASSIGNED")}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                      zoneFilter === "UNASSIGNED"
                        ? "border-[#16261E] bg-[#16261E] text-white"
                        : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                    )}
                  >
                    Chưa phân khu
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F4F1EA] pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Lọc trạng thái kệ">
                <button
                  type="button"
                  onClick={() => setStateFilter("ALL")}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition",
                    stateFilter === "ALL"
                      ? "border-[#166534] bg-[#166534] text-white"
                      : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                  )}
                >
                  Tất cả ({cells.length})
                </button>
                {legends.map(([state, label]) => {
                  const count = cells.filter((c) => c[layer].state === state).length;
                  const active = stateFilter === state;
                  return (
                    <button
                      key={state}
                      type="button"
                      onClick={() => setStateFilter(active ? "ALL" : state)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition",
                        active
                          ? "ring-2 ring-[#166534] ring-offset-1"
                          : "opacity-90 hover:opacity-100",
                        badgeColors[state]
                      )}
                    >
                      {label} ({count})
                    </button>
                  );
                })}
                <span className="mx-0.5 h-3.5 w-px bg-[#E4DFD5]" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() =>
                    setQuickFilter((q) => (q === "EXPIRING_SOON" ? "NONE" : "EXPIRING_SOON"))
                  }
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition",
                    quickFilter === "EXPIRING_SOON"
                      ? "border-amber-500 bg-amber-600 text-white shadow-2xs"
                      : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  )}
                >
                  <Clock size={11} />
                  Sắp hết hạn ≤ {expiryWarnDays} ngày ({expiringSoonCount})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQuickFilter((q) => (q === "EMPTY_SHELF" ? "NONE" : "EMPTY_SHELF"))
                  }
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition",
                    quickFilter === "EMPTY_SHELF"
                      ? "border-[#166534] bg-[#166534] text-white shadow-2xs"
                      : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                  )}
                >
                  <Package size={11} />
                  Kệ còn trống ({emptyShelfCount})
                </button>
              </div>
              <span className="text-[11px] font-medium text-[#576B60]">
                Cập nhật {time(map.data.generatedAt)}
              </span>
            </div>
          </div>

          {/* Structured Shelf Table (Distributor-style) or Interactive Floor Plans */}
          {viewMode === "table" ? (
            <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold text-[#16261E]">
                    Danh sách kệ &amp; vị trí lưu kho
                  </h3>
                  <p className="mt-0.5 text-xs text-[#576B60]">
                    Chọn một kệ để xem danh sách lô, tồn kho, nhiệt độ và thao tác xuất/chuyển.
                  </p>
                </div>
                <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#16261E]">
                  {cells.filter(matches).length} / {cells.length} kệ
                </span>
              </div>

              <div className="max-h-[620px] overflow-auto">
                <table className="w-full min-w-[920px] text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[#FBF9F5] shadow-[inset_0_-1px_0_#E4DFD5]">
                    <tr className="text-[10px] font-bold uppercase tracking-wide text-[#576B60]">
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleTableSort("code")}
                          className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                        >
                          Mã kệ / Vị trí
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleTableSort("expiry")}
                          className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                        >
                          Hàng hóa &amp; HSD gần nhất
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleTableSort("occupancy")}
                          className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                        >
                          Tồn / Sức chứa
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleTableSort("temperature")}
                          className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                        >
                          Nhiệt độ &amp; Độ ẩm
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleTableSort("state")}
                          className="inline-flex items-center gap-1 uppercase hover:text-[#16261E]"
                        >
                          Trạng thái
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE4]">
                    {cells
                      .filter(matches)
                      .sort((a, b) => {
                        const dir = tableSortDir === "asc" ? 1 : -1;
                        if (tableSortKey === "code") {
                          return dir * a.code.localeCompare(b.code, "vi");
                        }
                        if (tableSortKey === "occupancy") {
                          const diff = a.occupancyPercent - b.occupancyPercent;
                          return diff !== 0 ? dir * diff : a.code.localeCompare(b.code, "vi");
                        }
                        if (tableSortKey === "expiry") {
                          const ea = a.earliestExpiry || "9999-12-31";
                          const eb = b.earliestExpiry || "9999-12-31";
                          const diff = ea.localeCompare(eb);
                          return diff !== 0 ? dir * diff : a.code.localeCompare(b.code, "vi");
                        }
                        if (tableSortKey === "temperature") {
                          const ta = a.reading?.fresh ? a.reading.temperature : Number.POSITIVE_INFINITY;
                          const tb = b.reading?.fresh ? b.reading.temperature : Number.POSITIVE_INFINITY;
                          const diff = ta - tb;
                          return diff !== 0 ? dir * diff : a.code.localeCompare(b.code, "vi");
                        }
                        const rank = (s: HeatmapState) =>
                          s === "DANGER" ? 0 : s === "WARNING" ? 1 : s === "GOOD" ? 2 : s === "UNKNOWN" ? 3 : 4;
                        const diff = rank(a[layer].state) - rank(b[layer].state);
                        if (diff !== 0) return dir * diff;
                        return a.code.localeCompare(b.code, "vi");
                      })
                      .map((cell) => {
                        const signal = cell[layer];
                        const fillPct = Math.min(100, Math.max(0, cell.occupancyPercent));
                        const sortedLots = [...cell.lots].sort((a, b) =>
                          a.expiryDate.localeCompare(b.expiryDate)
                        );
                        const productNames = Array.from(
                          new Set(
                            sortedLots.map((l) => l.productName || l.productId).filter(Boolean)
                          )
                        );
                        return (
                          <tr
                            key={cell.locationId}
                            className="transition hover:bg-[#FBF9F5]"
                          >
                            <td className="px-4 py-3.5 align-top">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-[#166534]">
                                  {cell.code}
                                </span>
                                {cell.zoneCode && (
                                  <span
                                    className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                                    style={{ backgroundColor: cell.zoneColorHex || "#166534" }}
                                  >
                                    {cell.zoneCode}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] font-medium text-[#16261E]">
                                {cell.name}
                              </p>
                              <p className="mt-0.5 font-mono text-[10px] text-[#576B60]">
                                {cell.layout
                                  ? `Hàng ${cell.layout.row} · Cột ${cell.layout.column} · Tầng ${cell.layout.level}`
                                  : "Chưa xếp tọa độ"}
                              </p>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              {sortedLots.length > 0 ? (
                                <>
                                  <p className="max-w-[230px] truncate font-semibold text-[#16261E]">
                                    {productNames.join(", ")}
                                  </p>
                                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#576B60]">
                                    <span className="inline-flex items-center gap-1">
                                      <Package size={12} />
                                      {sortedLots.length} lô
                                    </span>
                                    <span>·</span>
                                    <span className="font-mono font-medium text-[#16261E]">
                                      {sortedLots[0].lotCode}
                                      {sortedLots.length > 1 ? ` +${sortedLots.length - 1}` : ""}
                                    </span>
                                  </p>
                                  {cell.earliestExpiry && (
                                    <p className="mt-0.5 text-[10px] font-medium text-[#576B60]">
                                      HSD gần nhất:{" "}
                                      <span className="font-mono font-semibold text-[#16261E]">
                                        {date(cell.earliestExpiry)}
                                      </span>
                                    </p>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] text-[#576B60]">Kệ trống</span>
                              )}
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <div className="flex items-baseline gap-1.5">
                                <span className="font-mono font-bold text-[#16261E]">
                                  {quantity(cell.quantityKg)}
                                </span>
                                <span className="font-mono text-[11px] text-[#576B60]">
                                  / {quantity(cell.capacityKg)} kg
                                </span>
                                <span
                                  className={cn(
                                    "ml-1 font-mono text-[11px] font-bold",
                                    metricColors[cell.capacity.state]
                                  )}
                                >
                                  ({quantity(cell.occupancyPercent)}%)
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-32 overflow-hidden rounded-full bg-[#16261E]/10">
                                <div
                                  className={cn(
                                    "h-full rounded-full transition-all",
                                    barColors[cell.capacity.state]
                                  )}
                                  style={{ width: `${fillPct}%` }}
                                />
                              </div>
                              {(cell.reservedKg > 0 || cell.heldKg > 0) && (
                                <p className="mt-1 text-[10px] text-[#576B60]">
                                  {cell.reservedKg > 0 && (
                                    <span>Giữ đơn {quantity(cell.reservedKg)} kg</span>
                                  )}
                                  {cell.reservedKg > 0 && cell.heldKg > 0 && " · "}
                                  {cell.heldKg > 0 && (
                                    <span className="font-semibold text-rose-700">
                                      Cách ly {quantity(cell.heldKg)} kg
                                    </span>
                                  )}
                                </p>
                              )}
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              {cell.reading?.fresh ? (
                                <>
                                  <p
                                    className={cn(
                                      "inline-flex items-center gap-1 font-mono font-bold",
                                      metricColors[cell.temperature.state]
                                    )}
                                  >
                                    <Thermometer size={12} />
                                    {quantity(cell.reading.temperature)}°C
                                  </p>
                                  <p className="mt-0.5 font-mono text-[11px] text-[#576B60]">
                                    Độ ẩm {quantity(cell.reading.humidity)}%
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-[#576B60]">
                                    {cell.temperaturePolicy}
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="text-[11px] font-medium text-[#576B60]">
                                    Chưa có số đo
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-[#576B60]">
                                    {cell.temperaturePolicy}
                                  </p>
                                </>
                              )}
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <div className="flex flex-col items-start gap-1">
                                <Signal signal={signal} />
                                {!cell.active && (
                                  <span className="rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2 py-0.5 text-[10px] font-semibold text-[#576B60]">
                                    Tạm ngưng
                                  </span>
                                )}
                                {cell.alerts.length > 0 && (
                                  <span className="text-[10px] font-semibold text-rose-700">
                                    {cell.alerts.length} cảnh báo mở
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-4 py-3.5 text-right align-top">
                              <div className="inline-flex items-center justify-end gap-2">
                                {canOperate && !cell.layout && (
                                  <button
                                    type="button"
                                    onClick={() => startEdit(cell)}
                                    className="rounded-lg border border-[#E4DFD5] bg-[#FBF9F5] px-2 py-1 text-[11px] font-semibold text-[#16261E] hover:bg-[#F4F1EA]"
                                  >
                                    Xếp tọa độ
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedId(cell.locationId)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#166534] hover:underline"
                                >
                                  <Eye size={13} />
                                  Chi tiết
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              {cells.filter(matches).length === 0 && (
                <p className="p-8 text-center text-sm text-[#576B60]">
                  Không có kệ nào khớp bộ lọc hiện tại.
                </p>
              )}
            </div>
          ) : viewMode === "zones" ? (
            <div className="space-y-4">
              {(() => {
                const visibleCells = cells.filter(matches);
                const zoneList = warehouseZones.data ?? [];
                const grouped: {
                  key: string;
                  title: string;
                  subtitle: string;
                  color: string;
                  zoneType?: string;
                  items: HeatmapCell[];
                }[] = [];

                for (const z of zoneList) {
                  if (zoneFilter !== "ALL" && zoneFilter !== z.id) continue;
                  const zCells = visibleCells.filter((c) => c.zoneId === z.id);
                  grouped.push({
                    key: z.id,
                    title: `${z.code} · ${z.name}`,
                    subtitle: `${z.tempMinC}–${z.tempMaxC}°C · ${z.humidityMin}–${z.humidityMax}% · ${z.onHandKg.toLocaleString("vi-VN")} kg${z.capacityTons ? ` / ${(z.capacityTons * 1000).toLocaleString("vi-VN")} kg` : ""}`,
                    color: z.colorHex || "#166534",
                    zoneType: z.zoneType,
                    items: zCells,
                  });
                }

                const unassignedCells = visibleCells.filter(
                  (c) => !c.zoneId || !zoneList.some((z) => z.id === c.zoneId)
                );
                if (
                  unassignedCells.length > 0 &&
                  (zoneFilter === "ALL" || zoneFilter === "UNASSIGNED")
                ) {
                  grouped.push({
                    key: "UNASSIGNED",
                    title: "Chưa phân khu",
                    subtitle: `${unassignedCells.length} kệ · ngưỡng mặc định`,
                    color: "#576B60",
                    items: unassignedCells,
                  });
                }

                if (grouped.length === 0) {
                  return (
                    <div className="rounded-2xl border border-[#E4DFD5] bg-white p-8 text-center text-sm text-[#576B60]">
                      Không có khu vực hoặc kệ khớp bộ lọc.
                    </div>
                  );
                }

                return grouped.map((room) => {
                  const roomReading = room.items.find((c) => c.reading?.fresh)?.reading;
                  const dangerCount = room.items.filter(
                    (c) => c.overall.state === "DANGER"
                  ).length;
                  return (
                    <section
                      key={room.key}
                      className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs"
                    >
                      <div
                        className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] bg-white px-4 py-3"
                        style={{
                          borderLeft: `4px solid ${room.color}`,
                          background: `linear-gradient(90deg, ${room.color}0D 0%, #FFFFFF 45%)`,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-[#16261E]">
                              {room.title}
                            </h3>
                            {room.zoneType && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
                                style={{ backgroundColor: room.color }}
                              >
                                {room.zoneType}
                              </span>
                            )}
                            {dangerCount > 0 && (
                              <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                                {dangerCount} cần xử lý
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-[#576B60]">
                            {room.subtitle}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          {roomReading ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#166534]">
                              <Thermometer size={12} />
                              {quantity(roomReading.temperature)}°C ·{" "}
                              {quantity(roomReading.humidity)}%
                            </span>
                          ) : (
                            <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-1 text-[11px] text-[#576B60]">
                              Chưa có số đo
                            </span>
                          )}
                          <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#16261E]">
                            {room.items.length} kệ
                          </span>
                        </div>
                      </div>
                      <div className="bg-[#FBF9F5] p-4">
                        {room.items.length === 0 ? (
                          <p className="text-xs text-[#576B60]">
                            Chưa có kệ trong khu vực này.
                          </p>
                        ) : (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {room.items.map((cell) => (
                              <Shelf
                                key={cell.locationId}
                                cell={cell}
                                layer={layer}
                                highlighted={!!searchTerm}
                                dimmed={false}
                                busy={busy}
                                canOperate={canOperate}
                                onDragStart={() =>
                                  setDraggedLocationId(cell.locationId)
                                }
                                open={() => setSelectedId(cell.locationId)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </section>
                  );
                });
              })()}
            </div>
          ) : (
          <div className="rounded-2xl border border-[#E4DFD5] bg-[#F4F1EA]/75 p-4">
            {/* Inbound Dock Header */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD5] bg-white px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#166534]">
                <ArrowDownToLine size={14} />
                Cửa nhập & KCS
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {activeLevels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {activeLevels.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setLevel(lv)}
                        className={cn(
                          "rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition",
                          level === lv
                            ? "border-[#166534] bg-[#166534] text-white"
                            : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]"
                        )}
                      >
                        T{lv} ({levelCounts.get(lv) ?? 0})
                      </button>
                    ))}
                  </div>
                )}
                <span className="font-mono text-[11px] font-medium text-[#576B60]">
                  Tầng {level} · {placed.length} kệ
                </span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: `44px repeat(${columns}, minmax(165px, 1fr))`,
                    gap: 12,
                    minWidth: columns * 175 + 48,
                  }}
                >
                  <span aria-hidden="true" />
                  {Array.from({ length: columns }, (_, i) => (
                    <span
                      key={`c${i}`}
                      className="rounded-lg border border-[#EFECE4] bg-white py-1 text-center font-mono text-[11px] font-semibold text-[#576B60]"
                    >
                      Cột {i + 1}
                    </span>
                  ))}

                  {Array.from({ length: rows }, (_, r) => [
                    <span
                      key={`r${r}`}
                      className="flex items-center justify-center rounded-lg border border-[#EFECE4] bg-white font-mono text-xs font-semibold text-[#576B60]"
                    >
                      H{r + 1}
                    </span>,
                    ...Array.from({ length: columns }, (_, c) => {
                      const slotKey = `${r + 1}:${c + 1}`;
                      const cell = grid.get(slotKey);
                      if (cell) {
                        const isMatch = matches(cell);
                        return (
                          <Shelf
                            key={cell.locationId}
                            cell={cell}
                            layer={layer}
                            highlighted={(!!searchTerm || zoneFilter !== "ALL") && isMatch}
                            dimmed={(!!searchTerm || zoneFilter !== "ALL") && !isMatch}
                            busy={busy}
                            canOperate={canOperate}
                            onDragStart={() => setDraggedLocationId(cell.locationId)}
                            open={() => setSelectedId(cell.locationId)}
                          />
                        );
                      }

                      if (!canOperate) {
                        return (
                          <div
                            key={slotKey}
                            className="flex min-h-32 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#E4DFD5] bg-white/40 text-xs text-[#8B978E]"
                          >
                            <span>Trống</span>
                            <span className="font-mono text-[10px] opacity-75">
                              H{r + 1}·C{c + 1}
                            </span>
                          </div>
                        );
                      }

                      const isDragOver = dragTargetKey === slotKey;
                      return (
                        <button
                          key={slotKey}
                          type="button"
                          aria-label={`Xếp kệ vào hàng ${r + 1}, cột ${c + 1}, tầng ${level}`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragTargetKey !== slotKey) {
                              setDragTargetKey(slotKey);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragTargetKey === slotKey) setDragTargetKey(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const idFromTransfer =
                              e.dataTransfer.getData("text/plain") ||
                              draggedLocationId ||
                              "";
                            void handleDropCell(r + 1, c + 1, idFromTransfer);
                          }}
                          onClick={() => {
                            setError("");
                            const nextNum = cells.length + 1;
                            const suggestedCode = `K${nextNum < 10 ? "0" + nextNum : nextNum}`;
                            setNewLocation({
                              code: suggestedCode,
                              name: `Khu kệ ${suggestedCode}`,
                              zoneId:
                                zoneFilter !== "ALL" && zoneFilter !== "UNASSIGNED"
                                  ? zoneFilter
                                  : "",
                              capacityTons: 0.5,
                              tempTargetC: 1.2,
                              humidityTarget: 85,
                            });
                            setEditMode(unplaced.length > 0 ? "select" : "create");
                            setEdit({
                              locationId:
                                unplaced.length > 0 ? unplaced[0].locationId : "",
                              row: r + 1,
                              column: c + 1,
                              level,
                            });
                          }}
                          className={cn(
                            "flex min-h-32 flex-col items-center justify-center gap-1 rounded-xl border-dashed text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#166534]",
                            isDragOver
                              ? "scale-[1.01] border-2 border-[#166534] bg-emerald-50 text-[#166534] shadow-xs"
                              : "border border-[#D7D2C6] bg-white/60 text-[#576B60] hover:border-[#166534] hover:bg-emerald-50/50 hover:text-[#166534]"
                          )}
                        >
                          <span>{isDragOver ? "Thả vào đây" : "+ Xếp kệ"}</span>
                          <span className="font-mono text-[10px] opacity-75">
                            H{r + 1}·C{c + 1}
                          </span>
                        </button>
                      );
                    }),
                  ])}
                </div>
              </div>
            </div>

            {/* Outbound Dock Footer */}
            <div className="mt-3 flex items-center justify-between rounded-xl border border-[#E4DFD5] bg-white px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#16261E]">
                <ArrowUpFromLine size={14} className="text-[#166534]" />
                Lối xuất kho FEFO
              </span>
              <span className="font-mono text-[11px] text-[#576B60]">
                {rows} hàng × {columns} cột
              </span>
            </div>
          </div>
          )}

          {map.data.warehouseAlerts > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/85 px-4 py-3 text-sm text-amber-900">
              <span className="font-semibold">
                {map.data.warehouseAlerts} cảnh báo kho đang mở.
              </span>
              {onViewAlerts && (
                <Button size="sm" variant="secondary" className="rounded-xl" onClick={onViewAlerts}>
                  Xem cảnh báo
                </Button>
              )}
            </div>
          )}

          <section className="space-y-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#16261E]">
                Kệ chưa xếp{" "}
                <span className="font-mono text-xs font-semibold text-[#576B60]">
                  ({unplaced.length})
                </span>
              </h3>
            </div>
            {unplaced.length ? (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {unplaced.filter(matches).map((c) => (
                  <div
                    key={c.locationId}
                    draggable={canOperate && !busy}
                    onDragStart={(e) => {
                      if (!canOperate) return;
                      e.dataTransfer.setData("text/plain", c.locationId);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggedLocationId(c.locationId);
                    }}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-3 py-2.5 transition hover:border-[#166534]/50 hover:bg-white",
                      canOperate && "cursor-grab active:cursor-grabbing"
                    )}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 items-center gap-2 text-left"
                      onClick={() => setSelectedId(c.locationId)}
                    >
                      {canOperate && (
                        <GripVertical
                          size={14}
                          className="shrink-0 text-[#576B60]/60"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#16261E]">
                          <span className="font-mono">{c.code}</span> · {c.name}
                        </p>
                        <p className="font-mono text-xs text-[#576B60]">
                          {quantity(c.quantityKg)} kg · {c.lots.length} lô
                        </p>
                      </div>
                    </button>
                    {canOperate && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-8 rounded-lg px-3"
                        onClick={() => startEdit(c)}
                      >
                        Xếp kệ
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#576B60]">
                {cells.length
                  ? "Tất cả kệ đã được bố trí trên sơ đồ."
                  : "Chưa có kệ nào. Bấm ô trống ở chế độ 2D Mặt bằng để tạo kệ."}
              </p>
            )}
          </section>
        </>
      )}

      {/* Slide-over Shelf Detail Drawer */}
      {selected && (
        <ShelfDrawer
          title={`${selected.code} · ${selected.name}`}
          subtitle={
            selected.layout
              ? `H${selected.layout.row}·C${selected.layout.column}·T${selected.layout.level}`
              : "Chưa gán tọa độ"
          }
          onClose={() => setSelectedId(null)}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {selected.zoneCode && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                  style={{ backgroundColor: selected.zoneColorHex || "#166534" }}
                >
                  {selected.zoneCode}
                  {selected.zoneName ? ` · ${selected.zoneName}` : ""}
                </span>
              )}
              <Signal signal={selected.capacity} />
              <Signal signal={selected.expiry} />
              <Signal signal={selected.temperature} />
              {!selected.active && (
                <span className="rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2.5 py-0.5 text-[11px] font-semibold text-[#576B60]">
                  Tạm ngưng
                </span>
              )}
            </div>

            <div className="rounded-2xl border border-[#E4DFD5] bg-white p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  ["Tồn thực tế", selected.quantityKg],
                  ["Cách ly", selected.heldKg],
                  ["Giữ đơn", selected.reservedKg],
                  ["Khả dụng", selected.availableKg],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-[#EFECE4] bg-[#FBF9F5] p-2.5"
                  >
                    <p className="text-[11px] font-medium text-[#576B60]">{label}</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#16261E]">
                      {quantity(Number(value))} kg
                    </p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-xs text-[#576B60]">
                <span>Sức chứa {quantity(selected.capacityKg)} kg</span>
                <span className="font-mono font-bold text-[#16261E]">
                  {quantity(selected.occupancyPercent)}%
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4DFD5] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#16261E]">
                  <Thermometer size={15} className="text-[#166534]" />
                  Nhiệt độ & độ ẩm
                </h3>
                {selected.reading && !selected.reading.fresh && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    Số đo cũ
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[#576B60]">
                {selected.temperature.label} · {selected.temperaturePolicy}
              </p>
              {selected.reading && (
                <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#EFECE4] pt-2.5">
                  <p className="font-mono text-base font-bold text-[#16261E]">
                    {quantity(selected.reading.temperature)}°C ·{" "}
                    {quantity(selected.reading.humidity)}%
                  </p>
                  <p className="text-[11px] text-[#576B60]">
                    {selected.reading.deviceName} ·{" "}
                    {selected.measurementScope === "WAREHOUSE"
                      ? "Cảm biến kho"
                      : selected.measurementScope === "ZONE"
                        ? "Cảm biến khu vực"
                        : "Cảm biến kệ"}{" "}
                    · {time(selected.reading.recordedAt)}
                  </p>
                </div>
              )}
            </div>

            <section className="space-y-2">
              <h3 className="text-sm font-bold text-[#16261E]">
                Lô hàng trên kệ{" "}
                <span className="font-mono text-xs font-semibold text-[#576B60]">
                  (FEFO · {sortedSelectedLots.length})
                </span>
              </h3>
              <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[11px] font-semibold uppercase tracking-wide text-[#576B60]">
                      <tr>
                        <th className="px-3 py-2.5">Lô / sản phẩm</th>
                        <th className="px-3 py-2.5">Hạn dùng</th>
                        <th className="px-3 py-2.5 text-right">Khả dụng / Tồn</th>
                        <th className="px-3 py-2.5">Trạng thái</th>
                        <th className="px-3 py-2.5">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {sortedSelectedLots.map((l) => (
                        <tr key={l.id} className="hover:bg-[#FBF9F5]">
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#16261E]">
                              {l.productName || l.productId}
                            </p>
                            <p className="font-mono text-[11px] text-[#576B60]">
                              {l.lotCode}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-[#16261E]">
                            {date(l.expiryDate)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <span className="font-semibold text-[#166534]">
                              {quantity(l.availableKg)}
                            </span>{" "}
                            <span className="text-[11px] text-[#576B60]">
                              / {quantity(l.quantityKg)} kg
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                                l.held
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-emerald-50 text-[#166534]"
                              )}
                            >
                              {l.held ? "Cách ly" : "Bình thường"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {canOperate ? (
                              <div className="flex flex-wrap gap-1">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 rounded-lg px-2.5 text-[11px]"
                                  onClick={() => {
                                    setError("");
                                    setInspectNote("");
                                    setInspectLot({
                                      id: l.id,
                                      lotCode: l.lotCode,
                                      held: l.held,
                                    });
                                  }}
                                >
                                  {l.held ? "Giải phóng" : "Cách ly"}
                                </Button>
                                {onQuickDocument &&
                                  l.availableKg > 0 &&
                                  !l.held &&
                                  selected.active && (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        className="h-7 rounded-lg px-2.5 text-[11px]"
                                        onClick={() => {
                                          const locId = selected.locationId;
                                          setSelectedId(null);
                                          onQuickDocument("OUTBOUND", l.lotId, locId);
                                        }}
                                      >
                                        Xuất
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 rounded-lg px-2.5 text-[11px]"
                                        onClick={() => {
                                          const locId = selected.locationId;
                                          setSelectedId(null);
                                          onQuickDocument("TRANSFER", l.lotId, locId);
                                        }}
                                      >
                                        Chuyển
                                      </Button>
                                    </>
                                  )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#576B60]">Chỉ xem</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!sortedSelectedLots.length && (
                  <p className="p-4 text-center text-xs text-[#576B60]">
                    Kệ trống.
                  </p>
                )}
              </div>
            </section>

            {selected.alerts.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#16261E]">
                    Cảnh báo liên quan
                  </h3>
                  {onViewAlerts && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setSelectedId(null);
                        onViewAlerts();
                      }}
                    >
                      Mở Cảnh báo →
                    </Button>
                  )}
                </div>
                {selected.alerts.map((a) => (
                  <p
                    key={a.id}
                    className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
                  >
                    <strong>{a.severity}</strong> ·{" "}
                    {a.status === "ACKNOWLEDGED" ? "Đã tiếp nhận" : "Đang mở"} ·{" "}
                    {a.message}
                  </p>
                ))}
              </section>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4DFD5] pt-4">
              <p className="text-xs text-[#576B60]">
                {selected.layout
                  ? `Cập nhật: ${selected.layout.updatedBy} · ${time(selected.layout.updatedAt)}`
                  : "Chưa gán tọa độ"}
              </p>
              {canOperate && (
                <Button size="sm" variant="secondary" className="rounded-xl" onClick={() => startEdit(selected)}>
                  Sửa tọa độ
                </Button>
              )}
            </div>
          </div>
        </ShelfDrawer>
      )}

      {/* Inspect / Quarantine Modal */}
      {inspectLot && (
        <Modal
          title={
            (inspectLot.held ? "Giải phóng cách ly · " : "Cách ly lô · ") +
            inspectLot.lotCode
          }
          onClose={() => !busy && setInspectLot(null)}
        >
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await mutate(
                  () =>
                    warehouseService.inspect(
                      warehouseId,
                      inspectLot.id,
                      !inspectLot.held,
                      inspectNote.trim()
                    ),
                  inspectLot.held
                    ? "Đã giải phóng cách ly lô."
                    : "Đã đưa lô vào cách ly."
                )
              ) {
                await client.invalidateQueries({
                  queryKey: ["warehouse", warehouseId],
                });
                setInspectLot(null);
              }
            }}
          >
            <label className="block space-y-1 text-xs font-semibold text-[#16261E]">
              <span>Lý do kiểm tra</span>
              <Input
                autoFocus
                required
                maxLength={500}
                value={inspectNote}
                onChange={(e) => setInspectNote(e.target.value)}
                placeholder="Nhập kết quả kiểm tra hoặc lý do…"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-rose-700">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setInspectLot(null)}
              >
                Hủy
              </Button>
              <Button type="submit" loading={busy}>
                Xác nhận
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Coordinate / New Shelf Modal */}
      {edit && (
        <Modal
          title="Xếp vị trí trên sơ đồ"
          onClose={() => !busy && setEdit(null)}
        >
          {!cells.find((c) => c.locationId === edit.locationId)?.layout && (
            <div className="mb-4 flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1">
              <button
                type="button"
                className={cn(
                  "flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all",
                  editMode === "create" || unplaced.length === 0
                    ? "bg-white text-[#166534] shadow-2xs"
                    : "text-[#576B60] hover:text-[#16261E]"
                )}
                onClick={() => setEditMode("create")}
              >
                + Tạo kệ mới
              </button>
              <button
                type="button"
                disabled={unplaced.length === 0}
                className={cn(
                  "flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all",
                  editMode === "select" && unplaced.length > 0
                    ? "bg-white text-[#16261E] shadow-2xs"
                    : "text-[#576B60] hover:text-[#16261E]",
                  unplaced.length === 0 && "cursor-not-allowed opacity-40"
                )}
                onClick={() => setEditMode("select")}
              >
                Chọn kệ chưa xếp ({unplaced.length})
              </button>
            </div>
          )}

          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (editMode === "create") {
                if (!newLocation.code.trim() || !newLocation.name.trim()) {
                  setError("Vui lòng nhập đầy đủ mã và tên kệ.");
                  return;
                }
                setBusy(true);
                setError("");
                let createdId: string | null = null;
                try {
                  const created = await warehouseService.saveLocation(warehouseId, {
                    code: newLocation.code.trim(),
                    name: newLocation.name.trim(),
                    zoneId: newLocation.zoneId || null,
                    capacityTons: Number(newLocation.capacityTons),
                    tempTargetC: Number(newLocation.tempTargetC),
                    humidityTarget: Number(newLocation.humidityTarget),
                  });
                  createdId = created.id;
                  await service.place(warehouseId, created.id, edit);
                  await client.invalidateQueries({
                    queryKey: ["warehouse"],
                  });
                  toast.success(
                    `Đã tạo và xếp vị trí ${newLocation.code} lên sơ đồ.`
                  );
                  setLevel(edit.level);
                  setEdit(null);
                } catch (err) {
                  if (createdId) {
                    await client.invalidateQueries({
                      queryKey: ["warehouse"],
                    });
                  }
                  setError(getApiErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              } else {
                if (
                  await mutate(
                    () => service.place(warehouseId, edit.locationId, edit),
                    "Đã lưu tọa độ kệ."
                  )
                ) {
                  setLevel(edit.level);
                  setEdit(null);
                }
              }
            }}
          >
            {editMode === "create" &&
            !cells.find((c) => c.locationId === edit.locationId)?.layout ? (
              <div className="space-y-3 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-semibold text-[#16261E]">
                    <span>Mã kệ</span>
                    <Input
                      aria-label="Mã vị trí"
                      required
                      placeholder="VD: K04"
                      value={newLocation.code}
                      onChange={(e) =>
                        setNewLocation({ ...newLocation, code: e.target.value })
                      }
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-[#16261E]">
                    <span>Sức chứa (tấn)</span>
                    <Input
                      aria-label="Sức chứa tấn"
                      type="number"
                      step={0.05}
                      min={0.01}
                      required
                      value={newLocation.capacityTons}
                      onChange={(e) =>
                        setNewLocation({
                          ...newLocation,
                          capacityTons: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                </div>
                <label className="block space-y-1 text-xs font-semibold text-[#16261E]">
                  <span>Tên kệ</span>
                  <Input
                    aria-label="Tên vị trí"
                    required
                    placeholder="VD: Kệ rau lá 04"
                    value={newLocation.name}
                    onChange={(e) =>
                      setNewLocation({ ...newLocation, name: e.target.value })
                    }
                  />
                </label>
                {(warehouseZones.data ?? []).filter((z) => z.active).length > 0 && (
                  <label className="block space-y-1 text-xs font-semibold text-[#16261E]">
                    <span>Khu vực</span>
                    <Select
                      aria-label="Khu vực"
                      value={newLocation.zoneId}
                      onChange={(e) =>
                        setNewLocation({ ...newLocation, zoneId: e.target.value })
                      }
                    >
                      <option value="">— Chưa phân khu —</option>
                      {(warehouseZones.data ?? [])
                        .filter((z) => z.active)
                        .map((z) => (
                          <option key={z.id} value={z.id}>
                            [{z.code}] {z.name}
                          </option>
                        ))}
                    </Select>
                  </label>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-semibold text-[#16261E]">
                    <span>Nhiệt độ (°C)</span>
                    <Input
                      aria-label="Nhiệt độ mục tiêu"
                      type="number"
                      step={0.1}
                      value={newLocation.tempTargetC}
                      onChange={(e) =>
                        setNewLocation({
                          ...newLocation,
                          tempTargetC: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-[#16261E]">
                    <span>Độ ẩm (%)</span>
                    <Input
                      aria-label="Độ ẩm mục tiêu"
                      type="number"
                      step={1}
                      min={0}
                      max={100}
                      value={newLocation.humidityTarget}
                      onChange={(e) =>
                        setNewLocation({
                          ...newLocation,
                          humidityTarget: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            ) : (
              <label className="block space-y-1 text-xs font-semibold text-[#16261E]">
                <span>Vị trí lưu trữ</span>
                <Select
                  aria-label="Vị trí lưu trữ"
                  required
                  value={edit.locationId}
                  onChange={(e) =>
                    setEdit({ ...edit, locationId: e.target.value })
                  }
                >
                  <option value="">Chọn kệ chưa xếp</option>
                  {cells
                    .filter((c) => !c.layout || c.locationId === edit.locationId)
                    .map((c) => (
                      <option key={c.locationId} value={c.locationId}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                </Select>
              </label>
            )}

            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  ["row", "Hàng", 30],
                  ["column", "Cột", 30],
                  ["level", "Tầng", 10],
                ] as const
              ).map(([field, label, max]) => (
                <label key={field} className="space-y-1 text-xs font-semibold text-[#16261E]">
                  <span>{label}</span>
                  <Input
                    aria-label={label}
                    type="number"
                    min={1}
                    max={max}
                    step={1}
                    required
                    value={edit[field]}
                    onChange={(e) =>
                      setEdit({ ...edit, [field]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
            </div>
            {error && (
              <p role="alert" className="text-sm text-rose-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-between gap-3">
              {cells.find((c) => c.locationId === edit.locationId)?.layout ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await mutate(
                        () => service.unplace(warehouseId, edit.locationId),
                        "Đã đưa kệ về danh sách chưa xếp."
                      )
                    )
                      setEdit(null);
                  }}
                >
                  Bỏ tọa độ
                </Button>
              ) : (
                <span />
              )}
              <Button
                disabled={busy || (editMode === "select" && !edit.locationId)}
                loading={busy}
                type="submit"
              >
                {editMode === "create" ? "Tạo & xếp kệ" : "Lưu tọa độ"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
