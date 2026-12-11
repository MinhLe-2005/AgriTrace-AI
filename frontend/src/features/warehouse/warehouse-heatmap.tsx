"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Check,
  Clock,
  GripVertical,
  Layers,
  MapPin,
  Minus,
  Package,
  RefreshCw,
  Search,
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
  GOOD: "border-emerald-200 bg-emerald-50/75 text-emerald-950",
  WARNING: "border-amber-300 bg-amber-50/85 text-amber-950",
  DANGER: "border-rose-300 bg-rose-50/85 text-rose-950",
  UNKNOWN: "border-[#D7D2C6] bg-[#F4F1EA] text-[#45564D]",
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
type ViewMode = "zones" | "2d" | "2.5d";

function Signal({ signal }: { signal: HeatmapSignal }) {
  const Icon = icons[signal.state];
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium " +
        colors[signal.state]
      }
    >
      <Icon size={12} aria-hidden="true" />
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
  viewMode,
  highlighted,
  dimmed,
  busy,
  onDragStart,
  open,
}: {
  cell: HeatmapCell;
  layer: Layer;
  viewMode: ViewMode;
  highlighted: boolean;
  dimmed: boolean;
  busy: boolean;
  onDragStart: () => void;
  open: () => void;
}) {
  const signal = cell[layer];
  const Icon = icons[signal.state];
  const fillPct = Math.min(100, Math.max(0, cell.occupancyPercent));

  return (
    <div
      draggable={!busy}
      onDragStart={(e) => {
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
          viewMode === "2.5d"
            ? "border-b-[5px] shadow-[0_10px_0_rgba(22,38,30,0.10),0_16px_28px_-10px_rgba(22,38,30,0.24)] hover:-translate-y-1.5"
            : "shadow-2xs hover:-translate-y-0.5 hover:shadow-md",
          highlighted && "ring-2 ring-[#166534] ring-offset-2",
          dimmed && "opacity-30"
        )}
      >
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <GripVertical
                size={13}
                className="opacity-35 transition-opacity group-hover:opacity-80 shrink-0"
                aria-hidden="true"
              />
              <span className="font-mono text-sm font-bold tracking-tight truncate">
                {cell.code}
              </span>
            </div>
            {cell.zoneCode && (
              <span
                className="mt-0.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                style={{ backgroundColor: cell.zoneColorHex || "#0f766e" }}
              >
                {cell.zoneCode}
              </span>
            )}
          </div>
          <span
            className={cn(
              "inline-flex size-6 items-center justify-center rounded-full border bg-white/80",
              signal.state === "DANGER"
                ? "border-rose-200 text-rose-700"
                : signal.state === "WARNING"
                  ? "border-amber-200 text-amber-700"
                  : signal.state === "GOOD"
                    ? "border-emerald-200 text-emerald-700"
                    : "border-[#E4DFD5] text-[#576B60]"
            )}
          >
            <Icon size={13} aria-hidden="true" />
          </span>
        </div>

        <div className="my-2">
          <p className="font-mono text-xl font-bold tracking-tight tabular-nums">
            {layer === "temperature"
              ? cell.reading?.fresh
                ? `${quantity(cell.reading.temperature)} °C`
                : "Chưa rõ"
              : layer === "expiry"
                ? cell.earliestExpiry
                  ? date(cell.earliestExpiry)
                  : "Trống"
                : `${quantity(cell.occupancyPercent)}%`}
          </p>
          <p className="mt-0.5 truncate text-[11px] opacity-80">
            {quantity(cell.quantityKg)} / {quantity(cell.capacityKg)} kg ·{" "}
            {cell.lots.length} lô
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10">
            <div
              className={cn("h-full rounded-full transition-all", barColors[signal.state])}
              style={{ width: `${fillPct}%` }}
            />
          </div>
          {(cell.heldKg > 0 || !cell.active || cell.reading?.simulated) && (
            <div className="flex flex-wrap gap-1 text-[10px] font-medium">
              {cell.heldKg > 0 && (
                <span className="rounded-full bg-white/90 px-1.5 py-0.5 text-rose-800">
                  Cách ly {quantity(cell.heldKg)}kg
                </span>
              )}
              {!cell.active && (
                <span className="rounded-full bg-white/90 px-1.5 py-0.5 text-slate-700">
                  Tạm ngưng
                </span>
              )}
              {cell.reading?.simulated && (
                <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[#576B60]">
                  Giả lập
                </span>
              )}
            </div>
          )}
        </div>
      </button>

      {/* Quick hover preview */}
      <div className="pointer-events-none invisible absolute left-1/2 top-full z-30 mt-2 w-60 -translate-x-1/2 rounded-xl border border-[#E4DFD5] bg-white p-3 text-xs text-[#16261E] opacity-0 shadow-lg transition-all group-hover:visible group-hover:opacity-100">
        <p className="font-bold">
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
                <span className="shrink-0 text-[#576B60]">
                  {quantity(l.quantityKg)} kg
                </span>
              </li>
            ))}
            {cell.lots.length > 3 && (
              <li className="text-[10px] text-[#576B60]">
                +{cell.lots.length - 3} lô khác…
              </li>
            )}
          </ul>
        ) : (
          <p className="mt-1.5 text-[11px] text-[#576B60]">Kệ hiện đang trống</p>
        )}
      </div>
    </div>
  );
}

export function WarehouseHeatmapPanel({
  warehouseId,
  liveStatus,
  onQuickDocument,
  onViewAlerts,
}: {
  warehouseId: string;
  liveStatus?: WarehouseLiveStatus;
  onQuickDocument?: (
    type: "OUTBOUND" | "TRANSFER",
    lotId: string,
    locationId: string
  ) => void;
  onViewAlerts?: () => void;
}) {
  const client = useQueryClient();
  const [layer, setLayer] = useState<Layer>("overall");
  const [viewMode, setViewMode] = useState<ViewMode>("zones");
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
  const placed = cells.filter((c) => c.layout?.level === level);
  const unplaced = cells.filter((c) => !c.layout);
  const rows = Math.max(3, ...placed.map((c) => c.layout!.row));
  const columns = Math.max(4, ...placed.map((c) => c.layout!.column));
  const grid = new Map(
    placed.map((c) => [`${c.layout!.row}:${c.layout!.column}`, c])
  );

  const searchTerm = debouncedSearch.trim().toLocaleLowerCase("vi");
  const matchesZone = (c: HeatmapCell) =>
    zoneFilter === "ALL"
      ? true
      : zoneFilter === "UNASSIGNED"
        ? !c.zoneId
        : c.zoneId === zoneFilter;
  const matches = (c: HeatmapCell) =>
    matchesZone(c) &&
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
    if (!droppedId || busy) return;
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
          ["GOOD", "Dưới 70%"],
          ["WARNING", "Từ 70% đến 100%"],
          ["DANGER", "Vượt 100%"],
          ["EMPTY", "Kệ trống"],
        ]
      : layer === "expiry"
        ? [
            ["GOOD", "An toàn hạn dùng"],
            ["WARNING", `Còn ≤ ${map.data?.expiryWarningDays ?? 3} ngày`],
            ["DANGER", "Quá hạn"],
            ["EMPTY", "Kệ trống"],
          ]
        : layer === "temperature"
          ? [
              ["GOOD", "Trong ngưỡng"],
              ["WARNING", "Vượt ngưỡng nhẹ"],
              ["DANGER", "Sự cố / lệch mục tiêu"],
              ["UNKNOWN", "Thiếu hoặc cũ số đo"],
            ]
          : [
              ["GOOD", "Ổn định"],
              ["WARNING", "Cần theo dõi"],
              ["DANGER", "Cần xử lý"],
              ["UNKNOWN", "Thiếu số đo mới"],
              ["EMPTY", "Kệ trống"],
            ];

  const sortedSelectedLots = selected
    ? [...selected.lots].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
    : [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#16261E] sm:text-xl">
            <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-[#166534]">
              <MapPin size={18} />
            </span>
            Sơ đồ mặt bằng kho lạnh
          </h2>
          <p className="mt-0.5 text-xs text-[#576B60]">
            Bấm kệ để mở ngăn chi tiết FEFO, hoặc kéo-thả kệ vào ô trống để sắp xếp mặt bằng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("zones")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition",
                viewMode === "zones"
                  ? "bg-white text-[#166534] shadow-xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              )}
            >
              <MapPin size={13} />
              Theo Khu vực
            </button>
            <button
              type="button"
              onClick={() => setViewMode("2d")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition",
                viewMode === "2d"
                  ? "bg-white text-[#16261E] shadow-xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              )}
            >
              <Layers size={13} />
              2D Mặt bằng
            </button>
            <button
              type="button"
              onClick={() => setViewMode("2.5d")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition",
                viewMode === "2.5d"
                  ? "bg-white text-[#166534] shadow-xs"
                  : "text-[#576B60] hover:text-[#16261E]"
              )}
            >
              <Box size={13} />
              2.5D Khối kệ
            </button>
          </div>

          <Button
            size="sm"
            variant="secondary"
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
              [
                "Đã xếp trên sơ đồ",
                `${cells.length - unplaced.length} / ${cells.length} kệ`,
              ],
              [
                "Tồn thực tế trên kệ",
                `${quantity(cells.reduce((s, c) => s + c.quantityKg, 0))} kg`,
              ],
              [
                "Kệ cần xử lý",
                `${cells.filter((c) => c.overall.state === "DANGER").length} kệ`,
              ],
              [
                "Thiếu số đo mới",
                `${cells.filter((c) => c.temperature.state === "UNKNOWN").length} kệ`,
              ],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl border border-[#E4DFD5] bg-white px-4 py-3 shadow-2xs"
              >
                <p className="text-xs font-medium text-[#576B60]">{label}</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#16261E]">
                  {value}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
            <label className="min-w-[140px] space-y-1 text-xs font-medium text-[#576B60]">
              <span>Lớp màu hiển thị</span>
              <Select
                aria-label="Lớp màu"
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
            <label className="min-w-[110px] space-y-1 text-xs font-medium text-[#576B60]">
              <span>Tầng kệ</span>
              <Select
                aria-label="Tầng"
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Tầng {i + 1}
                  </option>
                ))}
              </Select>
            </label>
            <label className="min-w-52 flex-1 space-y-1 text-xs font-medium text-[#576B60]">
              <span>Tìm nhanh kệ, khu vực, mã lô hoặc nông sản</span>
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#576B60]"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Tìm kệ hoặc lô"
                  className="pl-9"
                  placeholder="VD: K01, KHU-MAT, XL-131126, Xà Lách…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </label>
          </div>

          {uniqueZones.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#576B60] mr-1">Lọc khu vực (Zone):</span>
              <button
                type="button"
                onClick={() => setZoneFilter("ALL")}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold transition",
                  zoneFilter === "ALL"
                    ? "border-[#166534] bg-[#166534] text-white"
                    : "border-[#E4DFD5] bg-white text-[#45564D] hover:bg-[#F4F1EA]"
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
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition",
                    zoneFilter === z.id
                      ? "border-transparent text-white shadow-2xs"
                      : "border-[#E4DFD5] bg-white text-[#45564D] hover:bg-[#F4F1EA]"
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
                    "rounded-full border px-3 py-1 text-xs font-semibold transition",
                    zoneFilter === "UNASSIGNED"
                      ? "border-stone-700 bg-stone-700 text-white"
                      : "border-[#E4DFD5] bg-white text-[#45564D] hover:bg-[#F4F1EA]"
                  )}
                >
                  Chưa phân khu
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2" aria-label="Chú giải">
              {legends.map(([state, label]) => (
                <Signal key={state} signal={{ state, label }} />
              ))}
            </div>
            <span className="text-xs text-[#576B60]">
              Cập nhật {time(map.data.generatedAt)}
            </span>
          </div>

          {/* Interactive Warehouse Floor Plan */}
          {viewMode === "zones" ? (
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
                    subtitle: `${z.tempMinC}–${z.tempMaxC} °C · Độ ẩm ${z.humidityMin}–${z.humidityMax}% · ${z.onHandKg.toLocaleString("vi-VN")} kg${z.capacityTons ? ` / ${(z.capacityTons * 1000).toLocaleString("vi-VN")} kg` : ""}`,
                    color: z.colorHex || "#0f766e",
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
                    title: "Kệ chưa gán khu vực (Zone)",
                    subtitle: `${unassignedCells.length} vị trí lưu trữ dùng ngưỡng mục tiêu mặc định của kho`,
                    color: "#64748b",
                    items: unassignedCells,
                  });
                }

                if (grouped.length === 0) {
                  return (
                    <div className="rounded-2xl border border-[#E4DFD5] bg-white p-8 text-center text-sm text-[#576B60]">
                      Chưa có khu vực hoặc kệ nào khớp bộ lọc. Chuyển sang chế độ{" "}
                      <strong>2D Mặt bằng</strong> để sắp xếp kệ hoặc tạo Khu vực mới.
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
                        className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-4 py-3"
                        style={{
                          borderLeft: `6px solid ${room.color}`,
                          background: `linear-gradient(90deg, ${room.color}12 0%, #FFFFFF 55%)`,
                        }}
                      >
                        <div>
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
                              <span className="rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                                {dangerCount} kệ cần xử lý
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#576B60]">
                            {room.subtitle}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          {roomReading ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono font-semibold text-emerald-900">
                              <Thermometer size={13} />
                              {quantity(roomReading.temperature)}°C ·{" "}
                              {quantity(roomReading.humidity)}%
                            </span>
                          ) : (
                            <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-1 text-[#576B60]">
                              Chưa có số đo mới
                            </span>
                          )}
                          <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-1 font-semibold text-[#16261E]">
                            {room.items.length} kệ
                          </span>
                        </div>
                      </div>
                      <div className="bg-[#FBF9F5]/65 p-4">
                        {room.items.length === 0 ? (
                          <p className="text-xs text-[#576B60]">
                            Khu vực này chưa có kệ nào được gán. Vào tab{" "}
                            <strong>Danh sách vị trí</strong> để thêm kệ vào khu.
                          </p>
                        ) : (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {room.items.map((cell) => (
                              <Shelf
                                key={cell.locationId}
                                cell={cell}
                                layer={layer}
                                viewMode="2d"
                                highlighted={!!searchTerm}
                                dimmed={false}
                                busy={busy}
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
          <div className="rounded-2xl border border-[#E4DFD5] bg-gradient-to-b from-[#F4F1EA] to-[#EFECE4] p-4 shadow-inner">
            {/* Inbound Dock Header */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white/90 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#166534]">
                <ArrowDownToLine size={14} />
                CỬA NHẬP HÀNG & KIỂM ĐỊNH KCS
              </span>
              <span className="text-[#576B60]">
                Tầng {level} · {placed.length} kệ đang bố trí · Kéo-thả kệ vào ô trống
              </span>
            </div>

            <div className="overflow-x-auto pb-5">
              <div
                className={cn(
                  "transition-transform duration-300 ease-out",
                  viewMode === "2.5d" &&
                    "mx-auto origin-center rounded-2xl border border-[#D7D2C6] bg-[#FAF8F3]/80 p-3 shadow-[0_24px_40px_-16px_rgba(22,38,30,0.22)] [transform:perspective(1100px)_rotateX(22deg)]"
                )}
              >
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
                      className="rounded-lg bg-white/65 py-1 text-center text-[11px] font-semibold text-[#45564D]"
                    >
                      Dãy Cột {i + 1}
                    </span>
                  ))}

                  {Array.from({ length: rows }, (_, r) => [
                    <span
                      key={`r${r}`}
                      className="flex items-center justify-center rounded-lg bg-white/65 text-xs font-semibold text-[#45564D]"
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
                            viewMode={viewMode}
                            highlighted={(!!searchTerm || zoneFilter !== "ALL") && isMatch}
                            dimmed={(!!searchTerm || zoneFilter !== "ALL") && !isMatch}
                            busy={busy}
                            onDragStart={() => setDraggedLocationId(cell.locationId)}
                            open={() => setSelectedId(cell.locationId)}
                          />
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
                            "flex min-h-32 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#166534]",
                            isDragOver
                              ? "border-[#166534] bg-emerald-100/80 text-[#166534] scale-[1.02]"
                              : "border-[#D7D2C6] bg-white/45 text-[#576B60] hover:border-[#166534] hover:bg-emerald-50/70 hover:text-[#166534]"
                          )}
                        >
                          <span>{isDragOver ? "Thả kệ vào đây" : "+ Xếp kệ"}</span>
                          <span className="text-[10px] opacity-70">
                            H{r + 1} · C{c + 1}
                          </span>
                        </button>
                      );
                    }),
                  ])}
                </div>
              </div>
            </div>

            {/* Outbound Dock Footer */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white/90 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-sky-900">
                <ArrowUpFromLine size={14} />
                LỐI ĐI XE NÂNG & CỬA XUẤT KHO FEFO
              </span>
              <span className="text-[#576B60]">
                Nhiệt độ ưu tiên theo cảm biến Kệ → Khu vực (Zone) → Cả kho
              </span>
            </div>
          </div>
          )}

          {map.data.warehouseAlerts > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-900">
              <span className="font-medium">
                Có {map.data.warehouseAlerts} cảnh báo chung của kho đang cần theo dõi.
              </span>
              {onViewAlerts && (
                <Button size="sm" variant="secondary" onClick={onViewAlerts}>
                  Xem tab Cảnh báo
                </Button>
              )}
            </div>
          )}

          <section className="space-y-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#16261E]">
                  Kệ chưa xếp trên sơ đồ{" "}
                  <span className="text-[#576B60]">({unplaced.length})</span>
                </h3>
                <p className="text-xs text-[#576B60]">
                  Có thể kéo thẻ kệ bên dưới thả vào ô trống trên sơ đồ, hoặc bấm Xếp kệ.
                </p>
              </div>
            </div>
            {unplaced.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {unplaced.filter(matches).map((c) => (
                  <div
                    key={c.locationId}
                    draggable={!busy}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", c.locationId);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggedLocationId(c.locationId);
                    }}
                    className="flex cursor-grab items-center justify-between gap-3 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3 transition hover:border-[#166534]/50 hover:bg-white active:cursor-grabbing"
                  >
                    <button
                      type="button"
                      className="flex min-w-0 items-center gap-2 text-left"
                      onClick={() => setSelectedId(c.locationId)}
                    >
                      <GripVertical
                        size={14}
                        className="shrink-0 text-[#8B978E]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#16261E]">
                          {c.code} · {c.name}
                        </p>
                        <p className="text-xs text-[#576B60]">
                          {quantity(c.quantityKg)} kg · {c.lots.length} lô
                        </p>
                      </div>
                    </button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => startEdit(c)}
                    >
                      Xếp kệ
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#576B60]">
                {cells.length
                  ? "Tất cả vị trí lưu trữ đã được bố trí trên sơ đồ."
                  : "Chưa có vị trí lưu trữ. Hãy bấm vào một ô trống trên sơ đồ để tạo kệ mới."}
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
              ? `Hàng ${selected.layout.row} · Cột ${selected.layout.column} · Tầng ${selected.layout.level}`
              : "Chưa gán tọa độ trên sơ đồ"
          }
          onClose={() => setSelectedId(null)}
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              {selected.zoneCode && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold text-white"
                  style={{ backgroundColor: selected.zoneColorHex || "#0f766e" }}
                >
                  Khu {selected.zoneCode}
                  {selected.zoneName ? ` · ${selected.zoneName}` : ""}
                </span>
              )}
              <Signal signal={selected.capacity} />
              <Signal signal={selected.expiry} />
              <Signal signal={selected.temperature} />
              {!selected.active && (
                <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  Ngừng hoạt động
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Tồn thực tế", selected.quantityKg],
                ["Giữ chất lượng", selected.heldKg],
                ["Giữ cho đơn", selected.reservedKg],
                ["Khả dụng", selected.availableKg],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border border-[#E4DFD5] bg-white p-3"
                >
                  <p className="text-xs text-[#576B60]">{label}</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261E]">
                    {quantity(Number(value))} kg
                  </p>
                </div>
              ))}
            </div>

            <p className="text-xs text-[#576B60]">
              Sức chứa {quantity(selected.capacityKg)} kg · Đã dùng{" "}
              {quantity(selected.occupancyPercent)}%. Hàng giữ chất lượng và giữ cho đơn đều nằm trong tồn thực tế.
            </p>

            <div className="rounded-2xl border border-[#E4DFD5] bg-white p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#16261E]">
                <Thermometer size={16} className="text-[#166534]" />
                Nhiệt độ & độ ẩm bảo quản
              </h3>
              <p className="mt-1 text-sm text-[#45564D]">
                {selected.temperature.label} · {selected.temperaturePolicy}
              </p>
              {selected.reading && (
                <div className="mt-2 space-y-1 border-t border-[#EFECE4] pt-2">
                  <p className="font-mono text-base font-bold text-[#16261E]">
                    {quantity(selected.reading.temperature)} °C · Độ ẩm{" "}
                    {quantity(selected.reading.humidity)}%{" "}
                    {selected.reading.simulated && (
                      <span className="font-sans text-xs font-semibold text-[#A3630A]">
                        (GIẢ LẬP)
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#576B60]">
                    {selected.reading.deviceName} ·{" "}
                    {selected.measurementScope === "WAREHOUSE"
                      ? "Số đo đại diện cả kho"
                      : selected.measurementScope === "ZONE"
                        ? "Cảm biến cấp khu vực (Zone)"
                        : "Cảm biến tại kệ"}
                  </p>
                  <p className="text-xs text-[#576B60]">
                    Đo lúc {time(selected.reading.recordedAt)} · Nhận lúc{" "}
                    {time(selected.reading.receivedAt)}
                    {!selected.reading.fresh && " · SỐ ĐO ĐÃ CŨ"}
                  </p>
                </div>
              )}
            </div>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#16261E]">
                  Lô hàng trên kệ (Ưu tiên FEFO · {sortedSelectedLots.length})
                </h3>
              </div>
              <div className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead className="border-b border-[#E4DFD5] bg-[#F6F3EC] text-xs font-semibold text-[#45564D]">
                      <tr>
                        <th className="px-3 py-2">Lô / sản phẩm</th>
                        <th className="px-3 py-2">Hạn dùng</th>
                        <th className="px-3 py-2 text-right">Khả dụng / Tồn</th>
                        <th className="px-3 py-2">Trạng thái</th>
                        <th className="px-3 py-2">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {sortedSelectedLots.map((l) => (
                        <tr key={l.id} className="hover:bg-emerald-50/35">
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#16261E]">
                              {l.productName || l.productId}
                            </p>
                            <p className="font-mono text-xs text-[#576B60]">
                              {l.lotCode}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">
                            {date(l.expiryDate)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <span className="font-semibold text-[#166534]">
                              {quantity(l.availableKg)}
                            </span>{" "}
                            <span className="text-xs text-[#576B60]">
                              / {quantity(l.quantityKg)} kg
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={
                                "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold " +
                                (l.held
                                  ? "bg-rose-50 text-rose-800"
                                  : "bg-emerald-50 text-emerald-800")
                              }
                            >
                              {l.held ? "Cách ly" : "Bình thường"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              <Button
                                size="sm"
                                variant="secondary"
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
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!sortedSelectedLots.length && (
                  <p className="p-4 text-center text-sm text-[#576B60]">
                    Kệ hiện chưa có hàng.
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
                      onClick={() => {
                        setSelectedId(null);
                        onViewAlerts();
                      }}
                    >
                      Xử lý tại Cảnh báo →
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
                  ? `Cập nhật bởi ${selected.layout.updatedBy} lúc ${time(selected.layout.updatedAt)}`
                  : "Chưa gán tọa độ"}
              </p>
              <Button variant="secondary" onClick={() => startEdit(selected)}>
                Sửa tọa độ
              </Button>
            </div>
          </div>
        </ShelfDrawer>
      )}

      {/* Inspect / Quarantine Modal */}
      {inspectLot && (
        <Modal
          title={
            (inspectLot.held ? "Giải phóng cách ly · " : "Kiểm tra & cách ly · ") +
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
            <label className="block space-y-1 text-sm">
              <span>Kết quả kiểm tra và lý do</span>
              <Input
                autoFocus
                required
                maxLength={500}
                value={inspectNote}
                onChange={(e) => setInspectNote(e.target.value)}
                placeholder="Ghi rõ lý do kiểm tra chất lượng"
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
                Đóng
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
                  "flex-1 rounded-lg py-1.5 text-xs font-medium transition-all",
                  editMode === "create" || unplaced.length === 0
                    ? "bg-white font-semibold text-[#166534] shadow-xs"
                    : "text-[#576B60] hover:text-[#16261E]"
                )}
                onClick={() => setEditMode("create")}
              >
                + Tạo kệ mới trực tiếp
              </button>
              <button
                type="button"
                disabled={unplaced.length === 0}
                className={cn(
                  "flex-1 rounded-lg py-1.5 text-xs font-medium transition-all",
                  editMode === "select" && unplaced.length > 0
                    ? "bg-white font-semibold text-[#16261E] shadow-xs"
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
                  setError("Vui lòng nhập đầy đủ mã và tên vị trí lưu trữ.");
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
                    `Đã tạo và xếp vị trí ${newLocation.code} lên sơ đồ thành công!`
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
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                <p className="text-xs font-semibold text-[#166534]">
                  Thông tin vị trí lưu trữ mới
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-medium text-[#45564D]">
                    Mã vị trí / Kệ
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
                  <label className="text-xs font-medium text-[#45564D]">
                    Sức chứa (tấn)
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
                <label className="block text-xs font-medium text-[#45564D]">
                  Tên vị trí mô tả
                  <Input
                    aria-label="Tên vị trí"
                    required
                    placeholder="VD: Khu trữ dưa lưới & quả mọng"
                    value={newLocation.name}
                    onChange={(e) =>
                      setNewLocation({ ...newLocation, name: e.target.value })
                    }
                  />
                </label>
                {(warehouseZones.data ?? []).filter((z) => z.active).length > 0 && (
                  <label className="block text-xs font-medium text-[#45564D]">
                    Thuộc khu vực (Zone)
                    <Select
                      aria-label="Khu vực"
                      value={newLocation.zoneId}
                      onChange={(e) =>
                        setNewLocation({ ...newLocation, zoneId: e.target.value })
                      }
                    >
                      <option value="">— Chưa gắn khu vực —</option>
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
                  <label className="text-xs font-medium text-[#45564D]">
                    Nhiệt độ mục tiêu (°C)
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
                  <label className="text-xs font-medium text-[#45564D]">
                    Độ ẩm mục tiêu (%)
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
              <label className="block space-y-1 text-sm">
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
                <label key={field} className="space-y-1 text-sm">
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
            <p className="text-xs text-[#576B60]">
              Tối đa 30 hàng × 30 cột, 10 tầng. Mỗi ô chứa một vị trí lưu trữ.
            </p>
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
                {editMode === "create" ? "Tạo & xếp lên sơ đồ" : "Lưu tọa độ"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
