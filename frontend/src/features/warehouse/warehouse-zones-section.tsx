"use client";

import { useMemo, useState } from "react";
import {
  Edit3,
  Layers,
  MapPin,
  Plus,
  Power,
  Snowflake,
  Thermometer,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/utils/cn";
import type {
  StorageLocation,
  Warehouse,
  WarehouseCapacity,
  WarehouseZone,
} from "@/types/warehouse";
import type { HeatmapCell } from "@/types/warehouse-heatmap";
import { quantitySummary } from "./warehouse-utils";
import { regionLabel, warehouseTypeLabel } from "./warehouse-network-panel";

export const ZONE_TYPE_OPTIONS = [
  { value: "CHILLED", label: "Kho mát (2–6°C)", color: "#0f766e" },
  { value: "FROZEN", label: "Kho đông sâu (-18°C)", color: "#1d4ed8" },
  { value: "AMBIENT", label: "Kho thường (15–25°C)", color: "#15803d" },
  { value: "RECEIVING", label: "Tiếp nhận / KCS", color: "#b45309" },
  { value: "DISPATCH", label: "Chờ xuất / Bàn giao", color: "#7c3aed" },
  { value: "QUARANTINE", label: "Cách ly chất lượng", color: "#b91c1c" },
];

export function zoneTypeLabel(type?: string | null): string {
  return ZONE_TYPE_OPTIONS.find((z) => z.value === type)?.label ?? type ?? "Kho mát";
}

interface WarehouseZonesSectionProps {
  warehouse: Warehouse | undefined;
  capacity: WarehouseCapacity | undefined;
  zones: WarehouseZone[];
  locations: StorageLocation[];
  heatmapCells: HeatmapCell[];
  canOperate?: boolean;
  canManage?: boolean;
  onEditWarehouse: () => void;
  onToggleWarehouseStatus: () => void;
  onCreateZone: () => void;
  onEditZone: (zone: WarehouseZone) => void;
  onToggleZoneStatus: (zone: WarehouseZone) => void;
  onCreateLocation: (defaultZoneId?: string) => void;
  onEditLocation: (loc: StorageLocation) => void;
  onToggleLocationStatus: (loc: StorageLocation) => void;
}

export function WarehouseZonesSection({
  warehouse,
  capacity,
  zones,
  locations,
  heatmapCells,
  canOperate = true,
  canManage = true,
  onEditWarehouse,
  onToggleWarehouseStatus,
  onCreateZone,
  onEditZone,
  onToggleZoneStatus,
  onCreateLocation,
  onEditLocation,
  onToggleLocationStatus,
}: WarehouseZonesSectionProps) {
  const [selectedZoneFilter, setSelectedZoneFilter] = useState<string>("ALL");

  const cellByLocationId = useMemo(
    () => new Map(heatmapCells.map((c) => [c.locationId, c])),
    [heatmapCells]
  );

  const filteredLocations = useMemo(() => {
    if (selectedZoneFilter === "ALL") return locations;
    if (selectedZoneFilter === "UNASSIGNED") return locations.filter((l) => !l.zoneId);
    return locations.filter((l) => l.zoneId === selectedZoneFilter);
  }, [locations, selectedZoneFilter]);

  const allocatedPercent = useMemo(() => {
    if (!capacity || !capacity.capacityTons || capacity.capacityTons <= 0) return 0;
    return Math.min(100, Math.round((capacity.allocatedCapacityTons / capacity.capacityTons) * 100));
  }, [capacity]);

  return (
    <div className="space-y-4">
      {/* Warehouse Profile & Capacity Allocation Bar */}
      {warehouse && (
        <Card className="rounded-2xl border border-[#E4DFD5] bg-white p-5 shadow-2xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {warehouse.code && (
                  <span className="rounded-md bg-[#16261E] px-2 py-0.5 font-mono text-xs font-bold text-white">
                    {warehouse.code}
                  </span>
                )}
                <h3 className="text-base font-bold tracking-tight text-[#16261E]">
                  {warehouse.name}
                </h3>
                <span
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                    warehouse.active
                      ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                      : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]"
                  )}
                >
                  {warehouse.active ? "Đang hoạt động" : "Đã ngừng"}
                </span>
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#576B60]">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} className="text-[#166534]" />
                  {regionLabel(warehouse.region)}
                  {warehouse.province ? ` · ${warehouse.province}` : ""} — {warehouse.location}
                </span>
                <span>· {warehouseTypeLabel(warehouse.warehouseType)}</span>
                <span>· Phụ trách: {warehouse.managerName || "Chưa gán"}</span>
                <span className="font-mono">
                  · {warehouse.tempTargetC}°C / {warehouse.humidityTarget}%
                </span>
              </p>
            </div>
            {canManage && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={onEditWarehouse} className="rounded-xl">
                  <Edit3 size={14} />
                  Sửa kho
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={onToggleWarehouseStatus}
                  className={cn(
                    "rounded-xl",
                    warehouse.active
                      ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                      : "border-emerald-200 text-[#166534] hover:bg-emerald-50"
                  )}
                >
                  <Power size={14} />
                  {warehouse.active ? "Ngừng hoạt động" : "Kích hoạt lại"}
                </Button>
              </div>
            )}
          </div>

          {capacity && (
            <div className="mt-4 border-t border-[#EFECE4] pt-4">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#576B60]">
                  <WarehouseIcon size={14} className="text-[#166534]" />
                  Phân bổ sức chứa kệ
                </span>
                <span className="font-mono font-bold tabular-nums text-[#16261E]">
                  {capacity.allocatedCapacityTons} / {capacity.capacityTons} tấn
                  <span className="font-sans font-medium text-[#576B60]">
                    {" "}· Trống {capacity.unallocatedCapacityTons} tấn ({allocatedPercent}%)
                  </span>
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#F4F1EA]">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    allocatedPercent >= 95 ? "bg-[#D97706]" : "bg-[#166534]"
                  )}
                  style={{ width: `${allocatedPercent}%` }}
                />
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Multi-Zone (Khu vực) Management */}
      <Card className="rounded-2xl border border-[#E4DFD5] bg-white p-5 shadow-2xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-base font-bold tracking-tight text-[#16261E]">
            <Layers size={17} className="text-[#166534]" />
            Khu vực bảo quản
            <span className="font-mono text-xs font-semibold text-[#576B60]">
              ({zones.length})
            </span>
          </h3>
          {canOperate && (
            <Button
              size="sm"
              onClick={onCreateZone}
              disabled={!warehouse?.active}
              className="rounded-xl bg-[#166534] text-white hover:bg-[#14532d]"
            >
              <Plus size={14} />
              Thêm khu vực
            </Button>
          )}
        </div>

        {zones.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D7D2C6] bg-[#FBF9F5] p-6 text-center">
            <Snowflake size={22} className="mx-auto mb-2 text-[#166534]" />
            <p className="text-sm font-semibold text-[#16261E]">
              Chưa có khu vực bảo quản
            </p>
            {canOperate && (
              <Button
                size="sm"
                onClick={onCreateZone}
                disabled={!warehouse?.active}
                className="mt-3 rounded-xl bg-[#166534] text-white hover:bg-[#14532d]"
              >
                <Plus size={14} />
                Tạo khu vực
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {zones.map((z) => (
              <div
                key={z.id}
                className={cn(
                  "rounded-2xl border p-4 transition-all",
                  selectedZoneFilter === z.id
                    ? "border-[#166534] bg-emerald-50/35 ring-1 ring-[#166534]/20 shadow-2xs"
                    : "border-[#E4DFD5] bg-[#FBF9F5]/60 hover:border-[#C9C2B5] hover:bg-white"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: z.colorHex || "#166534" }}
                    />
                    <span className="font-mono text-xs font-extrabold text-[#16261E]">
                      {z.code}
                    </span>
                    <span className="truncate text-sm font-bold text-[#16261E]">
                      {z.name}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      z.active
                        ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                        : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]"
                    )}
                  >
                    {z.active ? "Hoạt động" : "Ngừng"}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[#576B60]">
                  <span className="rounded-md border border-[#E4DFD5] bg-white px-2 py-0.5 font-semibold text-[#16261E]">
                    {zoneTypeLabel(z.zoneType)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Thermometer size={11} className="text-[#166534]" />
                    {z.tempMinC}–{z.tempMaxC}°C · {z.humidityMin}–{z.humidityMax}%
                  </span>
                </div>

                {z.description && (
                  <p className="mt-1.5 line-clamp-2 text-[11px] text-[#576B60]">
                    {z.description}
                  </p>
                )}

                <div className="mt-3 border-t border-[#EFECE4] pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#576B60]">
                      <b className="font-mono text-[#16261E]">
                        {z.activeLocationCount}/{z.locationCount}
                      </b>{" "}
                      kệ ·{" "}
                      <b className="font-mono text-[#16261E]">
                        {quantitySummary(z.onHandKg)} kg
                      </b>
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#166534]">
                      {z.occupancyPercent}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, z.occupancyPercent)}%`,
                        backgroundColor: z.colorHex || "#166534",
                      }}
                    />
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedZoneFilter(selectedZoneFilter === z.id ? "ALL" : z.id)
                    }
                    className="text-[11px] font-semibold text-[#166534] hover:underline"
                  >
                    {selectedZoneFilter === z.id ? "Hiện tất cả" : `Lọc ${z.locationCount} kệ`}
                  </button>
                  {canOperate && (
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!warehouse?.active || !z.active}
                        onClick={() => onCreateLocation(z.id)}
                        className="h-7 rounded-lg px-2 text-[11px]"
                      >
                        + Kệ
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!warehouse?.active}
                        onClick={() => onEditZone(z)}
                        className="h-7 rounded-lg px-2 text-[11px]"
                      >
                        Sửa
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onToggleZoneStatus(z)}
                        className="h-7 rounded-lg px-2 text-[11px]"
                      >
                        {z.active ? "Ngừng" : "Bật"}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Locations Table */}
      <Card className="rounded-2xl border border-[#E4DFD5] bg-white p-5 shadow-2xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-base font-bold tracking-tight text-[#16261E]">
              Vị trí / Kệ lưu trữ{" "}
              <span className="font-mono text-xs font-semibold text-[#576B60]">
                ({filteredLocations.length}/{locations.length})
              </span>
            </h3>
            <select
              aria-label="Lọc theo khu vực"
              value={selectedZoneFilter}
              onChange={(e) => setSelectedZoneFilter(e.target.value)}
              className="h-8 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs font-medium text-[#16261E] outline-none focus:border-[#166534]"
            >
              <option value="ALL">Tất cả khu vực</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  [{z.code}] {z.name}
                </option>
              ))}
              <option value="UNASSIGNED">Chưa phân khu</option>
            </select>
          </div>
          {canOperate && (
            <Button
              size="sm"
              onClick={() =>
                onCreateLocation(
                  selectedZoneFilter !== "ALL" && selectedZoneFilter !== "UNASSIGNED"
                    ? selectedZoneFilter
                    : undefined
                )
              }
              disabled={!warehouse?.active}
              className="rounded-xl bg-[#166534] text-white hover:bg-[#14532d]"
            >
              <Plus size={14} />
              Thêm kệ
            </Button>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#EFECE4]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[11px] font-semibold uppercase tracking-wide text-[#576B60]">
                <th className="py-2.5 pl-3 pr-3">Mã & tên kệ</th>
                <th className="px-3 py-2.5">Khu vực</th>
                <th className="px-3 py-2.5">Tồn / sức chứa</th>
                <th className="px-3 py-2.5">Nhiệt độ / độ ẩm</th>
                <th className="px-3 py-2.5">Trạng thái</th>
                <th className="py-2.5 pl-3 pr-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {filteredLocations.map((loc) => {
                const cell = cellByLocationId.get(loc.id);
                return (
                  <tr key={loc.id} className="transition-colors hover:bg-[#FBF9F5]">
                    <td className="py-2.5 pl-3 pr-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-[#16261E]">{loc.code}</span>
                        {cell?.layout && (
                          <span className="rounded border border-[#E4DFD5] bg-[#F4F1EA] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#166534]">
                            H{cell.layout.row}·C{cell.layout.column}·T{cell.layout.level}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#576B60]">{loc.name}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {loc.zoneCode ? (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: loc.zoneColorHex || "#166534" }}
                        >
                          {loc.zoneCode} · {loc.zoneName}
                        </span>
                      ) : (
                        <span className="rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2.5 py-0.5 text-[11px] text-[#576B60]">
                          Chưa phân khu
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold tabular-nums text-[#16261E]">
                        {quantitySummary(cell?.quantityKg ?? 0)} kg / {loc.capacityTons} tấn
                      </div>
                      <div className="text-[11px] text-[#576B60]">
                        {cell?.occupancyPercent ?? 0}% · {cell?.lots.length ?? 0} lô
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold tabular-nums text-[#16261E]">
                        {cell?.reading?.fresh
                          ? `${cell.reading.temperature}°C / ${cell.reading.humidity}%`
                          : `${loc.tempTargetC}°C / ${loc.humidityTarget}%`}
                      </div>
                      {cell?.temperature && (
                        <div className="text-[11px] text-[#576B60]">
                          {cell.reading?.fresh ? cell.temperature.label : "Mục tiêu"}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          loc.active
                            ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                            : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]"
                        )}
                      >
                        {loc.active ? "Đang bật" : "Đã ngừng"}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 pr-3 text-right">
                      {canOperate ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!warehouse?.active}
                            onClick={() => onEditLocation(loc)}
                            className="h-7 rounded-lg px-2.5 text-xs"
                          >
                            Sửa
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onToggleLocationStatus(loc)}
                            className="h-7 rounded-lg px-2.5 text-xs"
                          >
                            {loc.active ? "Ngừng" : "Bật"}
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#576B60]">Chỉ xem</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredLocations.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#576B60]">
                    Chưa có vị trí kệ phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
