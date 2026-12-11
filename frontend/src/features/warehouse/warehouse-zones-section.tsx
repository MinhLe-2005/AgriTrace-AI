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
  { value: "RECEIVING", label: "Khu tiếp nhận / KCS", color: "#b45309" },
  { value: "DISPATCH", label: "Khu chờ xuất / Bàn giao", color: "#7c3aed" },
  { value: "QUARANTINE", label: "Khu cách ly chất lượng", color: "#b91c1c" },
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
    <div className="space-y-5">
      {/* Warehouse Profile & Capacity Allocation Bar */}
      {warehouse && (
        <Card className="p-5 border-stone-200/80 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {warehouse.code && (
                  <span className="rounded-md bg-emerald-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                    {warehouse.code}
                  </span>
                )}
                <h3 className="text-base font-bold text-stone-900">{warehouse.name}</h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    warehouse.active
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-stone-200 text-stone-600"
                  }`}
                >
                  {warehouse.active ? "Đang hoạt động" : "Đã ngừng"}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} className="text-emerald-700" />
                  {regionLabel(warehouse.region)}
                  {warehouse.province ? ` · ${warehouse.province}` : ""} — {warehouse.location}
                </span>
                <span>· {warehouseTypeLabel(warehouse.warehouseType)}</span>
                <span>· Phụ trách: {warehouse.managerName || "Chưa gán"}</span>
                <span>
                  · Mục tiêu: {warehouse.tempTargetC}°C / {warehouse.humidityTarget}%
                </span>
              </p>
            </div>
            {canManage && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={onEditWarehouse} className="rounded-xl">
                  <Edit3 size={14} className="mr-1.5" />
                  Sửa kho
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={onToggleWarehouseStatus}
                  className={`rounded-xl ${
                    warehouse.active
                      ? "text-rose-700 border-rose-200 hover:bg-rose-50"
                      : "text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                  }`}
                >
                  <Power size={14} className="mr-1.5" />
                  {warehouse.active ? "Ngừng hoạt động" : "Kích hoạt lại"}
                </Button>
              </div>
            )}
          </div>

          {capacity && (
            <div className="mt-4 pt-4 border-t border-stone-100">
              <div className="flex flex-wrap items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-stone-700 inline-flex items-center gap-1.5">
                  <WarehouseIcon size={14} className="text-emerald-700" />
                  Phân bổ sức chứa kệ / Tổng sức chứa kho
                </span>
                <span className="font-bold text-stone-900">
                  Đã phân bổ {capacity.allocatedCapacityTons} / {capacity.capacityTons} tấn (Còn
                  trống {capacity.unallocatedCapacityTons} tấn · {allocatedPercent}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-stone-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    allocatedPercent >= 95
                      ? "bg-amber-500"
                      : "bg-emerald-600"
                  }`}
                  style={{ width: `${allocatedPercent}%` }}
                />
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Multi-Zone (Khu vực) Management */}
      <Card className="p-5 border-stone-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-stone-900 flex items-center gap-2">
              <Layers size={18} className="text-emerald-700" />
              Khu vực bảo quản (Zones) trong kho ({zones.length})
            </h3>
            <p className="text-xs text-stone-500">
              Phân chia kho thành nhiều khu vực nhiệt độ / chức năng riêng (Khu Đông sâu, Khu Mát, KCS, Cách ly...) để quản lý kệ và giám sát chính xác.
            </p>
          </div>
          {canOperate && (
            <Button
              size="sm"
              onClick={onCreateZone}
              disabled={!warehouse?.active}
              className="bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl"
            >
              <Plus size={14} className="mr-1.5" />
              Thêm khu vực (Zone)
            </Button>
          )}
        </div>

        {zones.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-6 text-center">
            <Snowflake size={24} className="mx-auto text-emerald-700 mb-2" />
            <p className="text-sm font-semibold text-stone-800">
              Kho này chưa khai báo khu vực (Zone)
            </p>
            <p className="mt-1 text-xs text-stone-500 max-w-md mx-auto">
              Tạo các khu vực như Khu Mát Rau Lá (2–6°C), Khu Đông Sâu (-18°C), Khu Tiếp Nhận KCS để gom nhóm các kệ và áp ngưỡng nhiệt độ riêng cho từng khu.
            </p>
            {canOperate && (
              <Button
                size="sm"
                onClick={onCreateZone}
                disabled={!warehouse?.active}
                className="mt-3 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl"
              >
                <Plus size={14} className="mr-1" /> Tạo khu vực đầu tiên
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {zones.map((z) => (
              <div
                key={z.id}
                className={`rounded-2xl border p-4 transition-all ${
                  selectedZoneFilter === z.id
                    ? "border-emerald-600 bg-emerald-50/40 shadow-sm"
                    : "border-stone-200 bg-white hover:border-stone-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: z.colorHex || "#0f766e" }}
                    />
                    <span className="font-mono text-xs font-extrabold text-stone-900">
                      {z.code}
                    </span>
                    <span className="truncate text-sm font-bold text-stone-900">{z.name}</span>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      z.active
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-stone-200 text-stone-600"
                    }`}
                  >
                    {z.active ? "Hoạt động" : "Ngừng"}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-stone-600">
                  <span className="rounded-md bg-stone-100 px-2 py-0.5 font-semibold text-stone-700">
                    {zoneTypeLabel(z.zoneType)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Thermometer size={11} className="text-sky-600" />
                    {z.tempMinC}–{z.tempMaxC}°C · {z.humidityMin}–{z.humidityMax}%
                  </span>
                </div>

                {z.description && (
                  <p className="mt-1.5 text-[11px] text-stone-500 line-clamp-2">{z.description}</p>
                )}

                <div className="mt-3 pt-3 border-t border-stone-100">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-600">
                      <b>{z.activeLocationCount}/{z.locationCount}</b> kệ · Tồn{" "}
                      <b className="text-stone-900">{quantitySummary(z.onHandKg)} kg</b>
                    </span>
                    <span className="font-bold text-emerald-800">{z.occupancyPercent}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-stone-100 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, z.occupancyPercent)}%`,
                        backgroundColor: z.colorHex || "#0f766e",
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
                    className="text-[11px] font-semibold text-emerald-800 hover:underline"
                  >
                    {selectedZoneFilter === z.id ? "Hiện tất cả kệ" : `Lọc ${z.locationCount} kệ`}
                  </button>
                  {canOperate && (
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!warehouse?.active || !z.active}
                        onClick={() => onCreateLocation(z.id)}
                        className="h-7 px-2 text-[11px] rounded-lg"
                      >
                        + Kệ
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!warehouse?.active}
                        onClick={() => onEditZone(z)}
                        className="h-7 px-2 text-[11px] rounded-lg"
                      >
                        Sửa
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onToggleZoneStatus(z)}
                        className="h-7 px-2 text-[11px] rounded-lg"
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

      {/* Upgraded Locations Table (with Zone badges, Live Stock, Occupancy, Temp) */}
      <Card className="p-5 border-stone-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-stone-900">
              Vị trí / Kệ lưu trữ ({filteredLocations.length}/{locations.length})
            </h3>
            <select
              value={selectedZoneFilter}
              onChange={(e) => setSelectedZoneFilter(e.target.value)}
              className="h-8 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700"
            >
              <option value="ALL">Tất cả khu vực</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  [{z.code}] {z.name}
                </option>
              ))}
              <option value="UNASSIGNED">Chưa gắn khu vực</option>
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
              className="bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl"
            >
              <Plus size={14} className="mr-1.5" />
              Thêm vị trí / kệ
            </Button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-stone-500 uppercase text-[11px]">
                <th className="py-2 pr-3 font-semibold">Mã & Tên kệ</th>
                <th className="py-2 px-3 font-semibold">Khu vực (Zone)</th>
                <th className="py-2 px-3 font-semibold">Tồn / Sức chứa</th>
                <th className="py-2 px-3 font-semibold">Nhiệt độ / Độ ẩm</th>
                <th className="py-2 px-3 font-semibold">Trạng thái</th>
                <th className="py-2 pl-3 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredLocations.map((loc) => {
                const cell = cellByLocationId.get(loc.id);
                return (
                  <tr key={loc.id} className="hover:bg-stone-50">
                    <td className="py-2.5 pr-3">
                      <div className="font-bold text-stone-900">{loc.code}</div>
                      <div className="text-[11px] text-stone-500">
                        {loc.name}
                        {cell?.layout && (
                          <span className="ml-1.5 text-emerald-700">
                            · H{cell.layout.row}-C{cell.layout.column}-T{cell.layout.level}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      {loc.zoneCode ? (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: loc.zoneColorHex || "#0f766e" }}
                        >
                          {loc.zoneCode} · {loc.zoneName}
                        </span>
                      ) : (
                        <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] text-stone-500">
                          Chưa phân khu
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-stone-900">
                        {quantitySummary(cell?.quantityKg ?? 0)} kg / {loc.capacityTons} tấn
                      </div>
                      <div className="text-[11px] text-stone-500">
                        Lấp đầy {cell?.occupancyPercent ?? 0}% · {cell?.lots.length ?? 0} lô
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-stone-800">
                        {cell?.reading?.fresh
                          ? `${cell.reading.temperature}°C / ${cell.reading.humidity}%`
                          : `Mục tiêu ${loc.tempTargetC}°C / ${loc.humidityTarget}%`}
                      </div>
                      {cell?.temperature && (
                        <div className="text-[11px] text-stone-500">{cell.temperature.label}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          loc.active
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-stone-200 text-stone-600"
                        }`}
                      >
                        {loc.active ? "Đang bật" : "Đã ngừng"}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {canOperate ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!warehouse?.active}
                            onClick={() => onEditLocation(loc)}
                            className="h-7 px-2.5 text-xs rounded-lg"
                          >
                            Sửa
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onToggleLocationStatus(loc)}
                            className="h-7 px-2.5 text-xs rounded-lg"
                          >
                            {loc.active ? "Ngừng" : "Bật"}
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-stone-400">Chỉ xem</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredLocations.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-stone-500">
                    Chưa có vị trí kệ nào trong bộ lọc này.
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
