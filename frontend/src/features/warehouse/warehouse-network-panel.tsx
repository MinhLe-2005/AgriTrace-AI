"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Edit3,
  Globe2,
  Layers,
  MapPin,
  PackageSearch,
  Phone,
  Plus,
  Power,
  Search,
  Thermometer,
  Truck,
  UserCheck,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { warehouseService } from "@/services/warehouse.service";
import type { Warehouse, WarehouseSummary } from "@/types/warehouse";
import { quantity, quantitySummary } from "./warehouse-utils";

export const REGION_OPTIONS = [
  { value: "MIEN_BAC", label: "Miền Bắc" },
  { value: "MIEN_TRUNG", label: "Miền Trung" },
  { value: "TAY_NGUYEN", label: "Tây Nguyên" },
  { value: "MIEN_NAM", label: "Miền Nam" },
  { value: "DBSCL", label: "Đồng bằng sông Cửu Long" },
];

export const WAREHOUSE_TYPE_OPTIONS = [
  { value: "COLD_HUB", label: "Kho lạnh trung tâm" },
  { value: "REGIONAL_DEPOT", label: "Kho phân phối vùng" },
  { value: "TRANSIT", label: "Kho trung chuyển" },
  { value: "AMBIENT", label: "Kho nhiệt độ thường" },
];

export function regionLabel(region?: string | null): string {
  if (!region || region === "CHUA_PHAN_VUNG") return "Chưa phân vùng";
  return REGION_OPTIONS.find((r) => r.value === region)?.label ?? region;
}

export function warehouseTypeLabel(type?: string | null): string {
  return WAREHOUSE_TYPE_OPTIONS.find((t) => t.value === type)?.label ?? "Kho lạnh trung tâm";
}

interface WarehouseNetworkPanelProps {
  currentWarehouseId: string;
  warehouses: Warehouse[];
  onSelectWarehouse: (warehouseId: string, targetTab?: "overview" | "map" | "stock" | "documents" | "monitoring") => void;
  onCreateWarehouse?: () => void;
  onEditWarehouse?: (warehouse: Warehouse) => void;
  onToggleWarehouseStatus?: (warehouse: Warehouse) => void;
}

export function WarehouseNetworkPanel({
  currentWarehouseId,
  warehouses,
  onSelectWarehouse,
  onCreateWarehouse,
  onEditWarehouse,
  onToggleWarehouseStatus,
}: WarehouseNetworkPanelProps) {
  const [regionFilter, setRegionFilter] = useState<string>("");
  const [stockSearch, setStockSearch] = useState("");
  const [zoneTypeFilter, setZoneTypeFilter] = useState("");

  const overview = useQuery({
    queryKey: ["warehouse", "network-overview", regionFilter],
    queryFn: () => warehouseService.networkOverview(regionFilter || undefined),
    staleTime: 15_000,
  });

  const networkStock = useQuery({
    queryKey: ["warehouse", "network-inventory", stockSearch, regionFilter, zoneTypeFilter],
    queryFn: () =>
      warehouseService.networkInventory({
        q: stockSearch.trim() || undefined,
        region: regionFilter || undefined,
        zoneType: zoneTypeFilter || undefined,
      }),
    staleTime: 15_000,
  });

  const warehouseById = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w])),
    [warehouses]
  );

  const data = overview.data;
  const availableRegions = useMemo(() => {
    const set = new Set<string>(REGION_OPTIONS.map((r) => r.value));
    data?.regions.forEach((r) => set.add(r.region));
    return [...set];
  }, [data?.regions]);

  const toWarehouse = (summary: WarehouseSummary): Warehouse =>
    warehouseById.get(summary.id) ?? {
      id: summary.id,
      code: summary.code,
      name: summary.name,
      region: summary.region === "CHUA_PHAN_VUNG" ? null : summary.region,
      province: summary.province,
      warehouseType: summary.warehouseType,
      contactPhone: summary.contactPhone,
      location: summary.location,
      managerId: summary.managerId,
      managerName: summary.managerName,
      capacityTons: summary.capacityTons,
      tempTargetC: summary.tempTargetC,
      humidityTarget: summary.humidityTarget,
      active: summary.active,
    };

  return (
    <div className="space-y-4">
      {/* Region filter bar */}
      <div className="rounded-2xl border border-[#E4DFD5] bg-white px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#576B60]">
              <Globe2 size={14} className="text-[#166534]" />
              Khu vực
            </span>
            <button
              type="button"
              onClick={() => setRegionFilter("")}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                regionFilter === ""
                  ? "bg-[#166534] text-white shadow-2xs"
                  : "bg-[#F4F1EA] text-[#576B60] hover:bg-[#EAE5DA] hover:text-[#16261E]"
              }`}
            >
              Tất cả
            </button>
            {availableRegions.map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  regionFilter === reg
                    ? "bg-[#166534] text-white shadow-2xs"
                    : "bg-[#F4F1EA] text-[#576B60] hover:bg-[#EAE5DA] hover:text-[#16261E]"
                }`}
              >
                {regionLabel(reg)}
              </button>
            ))}
          </div>
          {onCreateWarehouse && (
            <Button
              size="sm"
              onClick={onCreateWarehouse}
              className="h-8 rounded-xl bg-[#166534] text-xs text-white hover:bg-[#14532D]"
            >
              <Plus size={14} />
              Thêm kho
            </Button>
          )}
        </div>
      </div>

      {/* Network KPI Cards */}
      {data && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
              <span>Kho hoạt động</span>
              <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-[#166534]">
                <Building2 size={16} />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold tabular-nums text-[#16261E]">
                {data.activeWarehouses}/{data.totalWarehouses}
              </span>
              <span className="text-xs font-medium text-[#166534]">kho</span>
            </div>
            <p className="mt-2 text-xs text-[#576B60]">
              {data.totalZones} khu · {data.totalLocations} kệ
            </p>
          </article>

          <article className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
              <span>Tổng tồn kho</span>
              <span className="flex size-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                <WarehouseIcon size={16} />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold tabular-nums text-[#16261E]">
                {quantitySummary(data.totalOnHandKg)}{" "}
                <span className="font-sans text-xs font-medium text-[#576B60]">kg</span>
              </span>
              <span className="font-mono text-xs font-semibold text-teal-700">
                {data.networkOccupancyPercent}%
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
              <div
                className={`h-full rounded-full transition-all ${
                  data.networkOccupancyPercent >= 85
                    ? "bg-rose-500"
                    : data.networkOccupancyPercent >= 65
                      ? "bg-amber-500"
                      : "bg-[#166534]"
                }`}
                style={{ width: `${Math.min(100, data.networkOccupancyPercent)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-[#576B60]">
              Khả dụng <b className="text-[#16261E]">{quantitySummary(data.totalAvailableKg)}</b> · Giữ{" "}
              <b className="text-[#16261E]">{quantitySummary(data.totalReservedKg)}</b> /{" "}
              {quantitySummary(data.totalCapacityKg)} kg
            </p>
          </article>

          <article className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
              <span>Cảnh báo rủi ro</span>
              <span
                className={`flex size-8 items-center justify-center rounded-xl ${
                  data.totalCriticalAlerts > 0
                    ? "bg-rose-50 text-rose-600"
                    : "bg-amber-50 text-amber-600"
                }`}
              >
                <AlertTriangle size={16} />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`font-mono text-2xl font-bold tabular-nums ${
                  data.totalCriticalAlerts > 0
                    ? "text-rose-700"
                    : data.totalOpenAlerts > 0
                      ? "text-amber-700"
                      : "text-[#166534]"
                }`}
              >
                {data.totalOpenAlerts}
              </span>
              <span className="text-xs text-[#576B60]">đang mở</span>
            </div>
            <p className="mt-2 text-xs text-[#576B60]">
              Nghiêm trọng <b className="text-rose-700">{data.totalCriticalAlerts}</b> · Cách ly{" "}
              <b className="text-[#16261E]">{data.totalHeldLots}</b>
            </p>
          </article>

          <article className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
              <span>Điều chuyển &amp; FEFO</span>
              <span className="flex size-8 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                <Truck size={16} />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold tabular-nums text-[#16261E]">
                {data.totalInTransitTransfers}
              </span>
              <span className="text-xs font-medium text-sky-700">đang luân chuyển</span>
            </div>
            <p className="mt-2 text-xs text-[#576B60]">
              Cận / quá hạn:{" "}
              <b className={data.totalExpiringLots > 0 ? "text-amber-700" : "text-[#166534]"}>
                {data.totalExpiringLots} lô
              </b>
            </p>
          </article>
        </div>
      )}

      {/* Regional Rollup */}
      {data && data.regions.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.regions.map((r) => (
            <button
              key={r.region}
              type="button"
              onClick={() => setRegionFilter(regionFilter === r.region ? "" : r.region)}
              className={`rounded-2xl border p-4 text-left transition-all ${
                regionFilter === r.region
                  ? "border-[#166534] bg-emerald-50/40 shadow-2xs"
                  : "border-[#E4DFD5] bg-white hover:border-[#166534]/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#16261E]">{regionLabel(r.region)}</span>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#166534]">
                  {r.activeWarehouseCount}/{r.warehouseCount} kho
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-xs text-[#576B60]">
                <span>
                  Tồn <b className="font-mono text-[#16261E]">{quantitySummary(r.onHandKg)} kg</b>
                </span>
                <span className="font-mono font-semibold text-[#16261E]">{r.occupancyPercent}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#EFECE4]">
                <div
                  className="h-full rounded-full bg-[#166534]"
                  style={{ width: `${Math.min(100, r.occupancyPercent)}%` }}
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#576B60]">
                <span>Khả dụng {quantitySummary(r.availableKg)} kg</span>
                {r.openAlerts > 0 && (
                  <span className="font-semibold text-amber-700">
                    {r.openAlerts} cảnh báo
                  </span>
                )}
                {r.expiringLots > 0 && (
                  <span className="font-semibold text-rose-700">
                    {r.expiringLots} cận hạn
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Multi-Warehouse Directory */}
      <section className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] px-5 py-3.5">
          <h3 className="text-sm font-bold text-[#16261E]">
            Danh mục kho ({data?.warehouses.length ?? 0})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] uppercase tracking-wide text-[#576B60]">
                <th className="py-2.5 pl-5 pr-3 font-semibold">Kho &amp; Khu vực</th>
                <th className="px-3 py-2.5 font-semibold">Phụ trách</th>
                <th className="px-3 py-2.5 font-semibold">Khu / Kệ</th>
                <th className="px-3 py-2.5 font-semibold">Tồn / Sức chứa</th>
                <th className="px-3 py-2.5 font-semibold">Chuỗi lạnh</th>
                <th className="px-3 py-2.5 font-semibold">Trạng thái</th>
                <th className="py-2.5 pl-3 pr-5 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {(data?.warehouses ?? []).map((w) => {
                const isSelected = w.id === currentWarehouseId;
                return (
                  <tr
                    key={w.id}
                    className={`transition-colors ${
                      isSelected ? "bg-emerald-50/40" : "hover:bg-[#FBF9F5]"
                    }`}
                  >
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {w.code && (
                          <span className="rounded-md bg-[#16261E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            {w.code}
                          </span>
                        )}
                        <span className="font-bold text-[#16261E]">{w.name}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            w.active
                              ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                              : "border-[#D8D1C4] bg-[#F4F1EA] text-[#576B60]"
                          }`}
                        >
                          {w.active ? "Hoạt động" : "Tạm ngừng"}
                        </span>
                        {isSelected && (
                          <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                            Đang mở
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#576B60]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={11} />
                          {regionLabel(w.region)}
                          {w.province ? ` · ${w.province}` : ""} — {w.location}
                        </span>
                        <span className="rounded bg-[#F4F1EA] px-1.5 py-0.5 text-[10px] font-medium text-[#576B60]">
                          {warehouseTypeLabel(w.warehouseType)}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-[#16261E]">
                      <div className="flex items-center gap-1.5">
                        <UserCheck size={12} className="text-[#576B60]" />
                        <span>{w.managerName || "Chưa gán"}</span>
                      </div>
                      {w.contactPhone && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#576B60]">
                          <Phone size={10} />
                          <span>{w.contactPhone}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5 font-semibold text-[#16261E]">
                        <Layers size={12} className="text-[#166534]" />
                        <span>{w.zoneCount} khu</span>
                      </div>
                      <div className="text-[11px] text-[#576B60]">
                        {w.activeLocationCount}/{w.locationCount} kệ bật
                      </div>
                    </td>
                    <td className="min-w-[160px] px-3 py-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono font-bold tabular-nums text-[#16261E]">
                          {quantitySummary(w.onHandKg)} kg
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-[#576B60]">
                          {w.occupancyPercent}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                        <div
                          className={`h-full rounded-full ${
                            w.occupancyPercent >= 85
                              ? "bg-rose-500"
                              : w.occupancyPercent >= 65
                                ? "bg-amber-500"
                                : "bg-[#166534]"
                          }`}
                          style={{ width: `${Math.min(100, w.occupancyPercent)}%` }}
                        />
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#576B60]">
                        Khả dụng {quantitySummary(w.availableKg)} / {quantitySummary(w.capacityKg)} kg
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1 font-mono font-semibold text-[#16261E]">
                        <Thermometer size={12} className="text-sky-600" />
                        <span>
                          {w.latestTempC != null ? `${w.latestTempC}°C` : `${w.tempTargetC}°C`}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#576B60]">
                        {w.sensorOnlineCount}/{w.sensorTotalCount} cảm biến
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {w.openAlertCount > 0 ? (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              w.criticalAlertCount > 0
                                ? "border-rose-200 bg-rose-50 text-rose-800"
                                : "border-amber-200 bg-amber-50 text-amber-800"
                            }`}
                          >
                            {w.openAlertCount} cảnh báo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#166534]">
                            <CheckCircle2 size={10} /> Ổn định
                          </span>
                        )}
                        {w.expiringLotCount > 0 && (
                          <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800">
                            {w.expiringLotCount} cận hạn
                          </span>
                        )}
                        {w.inTransitIncomingCount > 0 && (
                          <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800">
                            {w.inTransitIncomingCount} đang đến
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onSelectWarehouse(w.id, "overview")}
                          className="h-7 rounded-lg border-emerald-200 px-2.5 text-xs text-[#166534] hover:bg-emerald-50"
                        >
                          Mở kho
                          <ArrowRight size={12} />
                        </Button>
                        {onEditWarehouse && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onEditWarehouse(toWarehouse(w))}
                            className="h-7 rounded-lg px-2 text-xs"
                            title="Chỉnh sửa kho"
                            aria-label={`Chỉnh sửa ${w.name}`}
                          >
                            <Edit3 size={12} />
                          </Button>
                        )}
                        {onToggleWarehouseStatus && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onToggleWarehouseStatus(toWarehouse(w))}
                            className={`h-7 rounded-lg px-2 text-xs ${
                              w.active
                                ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                                : "border-emerald-200 text-[#166534] hover:bg-emerald-50"
                            }`}
                            title={w.active ? "Ngừng hoạt động" : "Kích hoạt lại"}
                            aria-label={w.active ? `Ngừng ${w.name}` : `Kích hoạt ${w.name}`}
                          >
                            <Power size={12} />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!overview.isLoading && (data?.warehouses.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#576B60]">
                    Chưa có kho trong khu vực này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cross-Warehouse Lot Finder */}
      <section className="overflow-hidden rounded-2xl border border-[#E4DFD5] bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#16261E]">
            <PackageSearch size={16} className="text-[#166534]" />
            Tra cứu lô toàn mạng lưới
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#576B60]" />
              <Input
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Mã lô, sản phẩm, kho, khu..."
                aria-label="Tìm lô toàn mạng lưới"
                className="h-8 w-60 rounded-xl border-[#D8D1C4] bg-[#FBF9F5] pl-8 text-xs"
              />
            </div>
            <select
              value={zoneTypeFilter}
              onChange={(e) => setZoneTypeFilter(e.target.value)}
              aria-label="Lọc loại khu vực"
              className="h-8 rounded-xl border border-[#D8D1C4] bg-[#FBF9F5] px-2.5 text-xs font-medium text-[#16261E]"
            >
              <option value="">Tất cả loại khu</option>
              <option value="FROZEN">Đông sâu</option>
              <option value="CHILLED">Kho mát</option>
              <option value="AMBIENT">Nhiệt độ thường</option>
              <option value="RECEIVING">Tiếp nhận KCS</option>
              <option value="DISPATCH">Chờ xuất</option>
              <option value="QUARANTINE">Cách ly</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] uppercase tracking-wide text-[#576B60]">
                <th className="py-2.5 pl-5 pr-3 font-semibold">Kho &amp; Khu vực</th>
                <th className="px-3 py-2.5 font-semibold">Khu / Kệ</th>
                <th className="px-3 py-2.5 font-semibold">Lô &amp; Nông sản</th>
                <th className="px-3 py-2.5 font-semibold">Hạn dùng</th>
                <th className="px-3 py-2.5 text-right font-semibold">Khả dụng / Tồn</th>
                <th className="py-2.5 pl-3 pr-5 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {(networkStock.data ?? []).slice(0, 50).map((item) => (
                <tr key={item.balanceId} className="transition-colors hover:bg-[#FBF9F5]">
                  <td className="py-2.5 pl-5 pr-3">
                    <div className="font-semibold text-[#16261E]">
                      {item.warehouseCode ? `[${item.warehouseCode}] ` : ""}
                      {item.warehouseName}
                    </div>
                    <div className="text-[11px] text-[#576B60]">{regionLabel(item.region)}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      {item.zoneCode ? (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#166534]">
                          {item.zoneCode}
                        </span>
                      ) : (
                        <span className="rounded bg-[#F4F1EA] px-1.5 py-0.5 text-[10px] text-[#576B60]">
                          Chưa phân khu
                        </span>
                      )}
                      <span className="font-semibold text-[#16261E]">{item.locationCode}</span>
                    </div>
                    <div className="text-[11px] text-[#576B60]">
                      {item.zoneName ? `${item.zoneName} · ` : ""}
                      {item.locationName}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[#16261E]">
                      {item.productName || item.productId}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#576B60]">
                      <span className="font-mono font-semibold text-[#16261E]">{item.lotCode}</span>
                      {item.productName && item.productName !== item.productId && (
                        <span className="font-mono text-[10px] text-[#576B60]">
                          {item.productId}
                        </span>
                      )}
                      {item.held && (
                        <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                          Cách ly
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono font-medium text-[#16261E]">{item.expiryDate}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="font-mono font-bold tabular-nums text-[#166534]">
                      {quantity(item.availableKg)} kg
                    </div>
                    <div className="text-[11px] text-[#576B60]">
                      Tồn {quantity(item.quantityKg)} · Giữ {quantity(item.reservedKg)}
                    </div>
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onSelectWarehouse(item.warehouseId, "stock")}
                      className="h-7 rounded-lg px-2.5 text-xs"
                    >
                      Xem kho
                    </Button>
                  </td>
                </tr>
              ))}
              {!networkStock.isLoading && (networkStock.data?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#576B60]">
                    Không có lô hàng khớp bộ lọc.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
