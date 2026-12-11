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
import { Card } from "@/components/ui/card";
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
  onCreateWarehouse: () => void;
  onEditWarehouse: (warehouse: Warehouse) => void;
  onToggleWarehouseStatus: (warehouse: Warehouse) => void;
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
    <div className="space-y-5">
      {/* Region filter bar */}
      <Card className="p-4 border-stone-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500 mr-1">
              <Globe2 size={14} className="text-emerald-700" />
              Khu vực / Miền:
            </span>
            <button
              type="button"
              onClick={() => setRegionFilter("")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                regionFilter === ""
                  ? "bg-emerald-800 text-white shadow-sm"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              Tất cả mạng lưới
            </button>
            {availableRegions.map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                  regionFilter === reg
                    ? "bg-emerald-800 text-white shadow-sm"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                {regionLabel(reg)}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            onClick={onCreateWarehouse}
            className="bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl"
          >
            <Plus size={15} className="mr-1.5" />
            Thêm kho mới
          </Button>
        </div>
      </Card>

      {/* Network KPI Cards */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card className="p-4 border-stone-200/80 bg-gradient-to-br from-emerald-50/70 to-white">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>Mạng lưới kho & khu vực</span>
              <Building2 size={16} className="text-emerald-700" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-stone-900">
                {data.activeWarehouses}/{data.totalWarehouses}
              </span>
              <span className="text-xs font-medium text-emerald-700">kho hoạt động</span>
            </div>
            <p className="mt-1.5 text-xs text-stone-600">
              {data.totalZones} khu vực (zone) · {data.totalLocations} vị trí kệ
            </p>
          </Card>

          <Card className="p-4 border-stone-200/80 bg-white">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>Tổng tồn kho toàn mạng</span>
              <WarehouseIcon size={16} className="text-teal-700" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-stone-900">
                {quantitySummary(data.totalOnHandKg)} kg
              </span>
              <span className="text-xs font-semibold text-teal-700">
                ({data.networkOccupancyPercent}%)
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full rounded-full bg-stone-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  data.networkOccupancyPercent >= 85
                    ? "bg-rose-500"
                    : data.networkOccupancyPercent >= 65
                      ? "bg-amber-500"
                      : "bg-emerald-600"
                }`}
                style={{ width: `${Math.min(100, data.networkOccupancyPercent)}%` }}
              />
            </div>
            <p className="mt-1 text-[11px] text-stone-500">
              Khả dụng: <b>{quantitySummary(data.totalAvailableKg)} kg</b> · Giữ đơn:{" "}
              <b>{quantitySummary(data.totalReservedKg)} kg</b> / Sức chứa{" "}
              {quantitySummary(data.totalCapacityKg)} kg
            </p>
          </Card>

          <Card className="p-4 border-stone-200/80 bg-white">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>Cảnh báo chuỗi lạnh & rủi ro</span>
              <AlertTriangle
                size={16}
                className={data.totalCriticalAlerts > 0 ? "text-rose-600" : "text-amber-600"}
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-2xl font-extrabold ${
                  data.totalCriticalAlerts > 0
                    ? "text-rose-700"
                    : data.totalOpenAlerts > 0
                      ? "text-amber-700"
                      : "text-emerald-700"
                }`}
              >
                {data.totalOpenAlerts}
              </span>
              <span className="text-xs text-stone-500">cảnh báo đang mở</span>
            </div>
            <p className="mt-1.5 text-xs text-stone-600">
              Nghiêm trọng: <b className="text-rose-700">{data.totalCriticalAlerts}</b> · Lô cách
              ly: <b>{data.totalHeldLots}</b>
            </p>
          </Card>

          <Card className="p-4 border-stone-200/80 bg-white">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>Điều chuyển & hạn dùng</span>
              <Truck size={16} className="text-indigo-700" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-stone-900">
                {data.totalInTransitTransfers}
              </span>
              <span className="text-xs text-indigo-700 font-medium">phiếu luân chuyển đang đi</span>
            </div>
            <p className="mt-1.5 text-xs text-stone-600">
              Lô sắp / quá hạn cần ưu tiên FEFO:{" "}
              <b className={data.totalExpiringLots > 0 ? "text-amber-700" : "text-emerald-700"}>
                {data.totalExpiringLots}
              </b>
            </p>
          </Card>
        </div>
      )}

      {/* Regional Rollup */}
      {data && data.regions.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {data.regions.map((r) => (
            <button
              key={r.region}
              type="button"
              onClick={() => setRegionFilter(regionFilter === r.region ? "" : r.region)}
              className={`text-left rounded-2xl border p-4 transition-all ${
                regionFilter === r.region
                  ? "border-emerald-600 bg-emerald-50/50 shadow-sm"
                  : "border-stone-200 bg-white hover:border-emerald-300"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-stone-900">{regionLabel(r.region)}</span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  {r.activeWarehouseCount}/{r.warehouseCount} kho
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-xs text-stone-600">
                <span>
                  Tồn: <b className="text-stone-900">{quantitySummary(r.onHandKg)} kg</b>
                </span>
                <span>Lấp đầy: {r.occupancyPercent}%</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-stone-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-600"
                  style={{ width: `${Math.min(100, r.occupancyPercent)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center gap-3 text-[11px] text-stone-500">
                <span>Khả dụng: {quantitySummary(r.availableKg)} kg</span>
                {r.openAlerts > 0 && (
                  <span className="font-semibold text-amber-700">
                    {r.openAlerts} cảnh báo
                  </span>
                )}
                {r.expiringLots > 0 && (
                  <span className="font-semibold text-rose-700">
                    {r.expiringLots} lô cận hạn
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Multi-Warehouse Directory & Side-by-Side Comparison */}
      <Card className="p-5 border-stone-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-bold text-stone-900">
              Danh mục & So sánh hiệu suất đa kho ({data?.warehouses.length ?? 0} kho)
            </h3>
            <p className="text-xs text-stone-500">
              Chọn bất kỳ kho nào để đi sâu vào sơ đồ kệ 2D/2.5D, phân khu, nhập/xuất FEFO và giám sát IoT.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-stone-500 uppercase text-[11px]">
                <th className="py-2.5 pr-3 font-semibold">Kho & Khu vực</th>
                <th className="py-2.5 px-3 font-semibold">Phụ trách</th>
                <th className="py-2.5 px-3 font-semibold">Khu / Kệ</th>
                <th className="py-2.5 px-3 font-semibold">Tồn / Sức chứa</th>
                <th className="py-2.5 px-3 font-semibold">Chuỗi lạnh</th>
                <th className="py-2.5 px-3 font-semibold">Cảnh báo / Lô</th>
                <th className="py-2.5 pl-3 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {(data?.warehouses ?? []).map((w) => {
                const isSelected = w.id === currentWarehouseId;
                return (
                  <tr
                    key={w.id}
                    className={`transition-colors ${
                      isSelected ? "bg-emerald-50/50" : "hover:bg-stone-50/80"
                    }`}
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        {w.code && (
                          <span className="rounded-md bg-emerald-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            {w.code}
                          </span>
                        )}
                        <span className="font-bold text-stone-900">{w.name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            w.active
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-200 text-stone-600"
                          }`}
                        >
                          {w.active ? "Đang hoạt động" : "Tạm ngừng"}
                        </span>
                        {isSelected && (
                          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                            Đang mở
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={11} />
                          {regionLabel(w.region)}
                          {w.province ? ` · ${w.province}` : ""} — {w.location}
                        </span>
                        <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-600">
                          {warehouseTypeLabel(w.warehouseType)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-stone-700">
                      <div className="flex items-center gap-1.5">
                        <UserCheck size={12} className="text-stone-400" />
                        <span>{w.managerName || "Chưa gán"}</span>
                      </div>
                      {w.contactPhone && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-stone-500">
                          <Phone size={10} />
                          <span>{w.contactPhone}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5 font-semibold text-stone-800">
                        <Layers size={12} className="text-emerald-700" />
                        <span>{w.zoneCount} khu</span>
                      </div>
                      <div className="text-[11px] text-stone-500">
                        {w.activeLocationCount}/{w.locationCount} kệ bật
                      </div>
                    </td>
                    <td className="py-3 px-3 min-w-[160px]">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-bold text-stone-900">
                          {quantitySummary(w.onHandKg)} kg
                        </span>
                        <span className="text-[11px] font-semibold text-stone-500">
                          {w.occupancyPercent}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full rounded-full bg-stone-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            w.occupancyPercent >= 85
                              ? "bg-rose-500"
                              : w.occupancyPercent >= 65
                                ? "bg-amber-500"
                                : "bg-emerald-600"
                          }`}
                          style={{ width: `${Math.min(100, w.occupancyPercent)}%` }}
                        />
                      </div>
                      <div className="mt-0.5 text-[10px] text-stone-500">
                        Khả dụng {quantitySummary(w.availableKg)} / {quantitySummary(w.capacityKg)} kg
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1 font-semibold text-stone-800">
                        <Thermometer size={12} className="text-sky-600" />
                        <span>
                          {w.latestTempC != null ? `${w.latestTempC}°C` : `Mục tiêu ${w.tempTargetC}°C`}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500">
                        Cảm biến: {w.sensorOnlineCount}/{w.sensorTotalCount} online
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {w.openAlertCount > 0 ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              w.criticalAlertCount > 0
                                ? "bg-rose-100 text-rose-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {w.openAlertCount} cảnh báo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 size={10} /> Ổn định
                          </span>
                        )}
                        {w.expiringLotCount > 0 && (
                          <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                            {w.expiringLotCount} cận hạn
                          </span>
                        )}
                        {w.inTransitIncomingCount > 0 && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            {w.inTransitIncomingCount} đang chuyển đến
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onSelectWarehouse(w.id, "overview")}
                          className="h-7 px-2.5 text-xs rounded-lg border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                        >
                          Mở kho
                          <ArrowRight size={12} className="ml-1" />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onEditWarehouse(toWarehouse(w))}
                          className="h-7 px-2 text-xs rounded-lg"
                          title="Chỉnh sửa thông tin kho"
                        >
                          <Edit3 size={12} />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onToggleWarehouseStatus(toWarehouse(w))}
                          className={`h-7 px-2 text-xs rounded-lg ${
                            w.active
                              ? "text-rose-700 border-rose-200 hover:bg-rose-50"
                              : "text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                          }`}
                          title={w.active ? "Ngừng hoạt động kho" : "Kích hoạt lại kho"}
                        >
                          <Power size={12} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!overview.isLoading && (data?.warehouses.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-stone-500">
                    Chưa có kho nào trong khu vực đã chọn. Nhấn &ldquo;Thêm kho mới&rdquo; để khởi tạo.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Cross-Warehouse Lot / Product Finder */}
      <Card className="p-5 border-stone-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-stone-900 flex items-center gap-2">
              <PackageSearch size={18} className="text-emerald-700" />
              Tra cứu tồn kho & vị trí lô hàng xuyên tất cả các kho
            </h3>
            <p className="text-xs text-stone-500">
              Tìm nhanh 1 mã lô hoặc nông sản đang nằm rải rác ở những kho, khu vực và kệ nào (xếp theo hạn dùng FEFO).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <Input
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Tìm mã lô, tên SP, mã kho, khu vực..."
                className="pl-8 h-9 w-64 text-xs rounded-xl"
              />
            </div>
            <select
              value={zoneTypeFilter}
              onChange={(e) => setZoneTypeFilter(e.target.value)}
              className="h-9 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700"
            >
              <option value="">Tất cả loại khu</option>
              <option value="FROZEN">Khu Đông sâu</option>
              <option value="CHILLED">Khu Kho mát</option>
              <option value="AMBIENT">Khu Nhiệt độ thường</option>
              <option value="RECEIVING">Khu Tiếp nhận KCS</option>
              <option value="DISPATCH">Khu Chờ xuất</option>
              <option value="QUARANTINE">Khu Cách ly</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-stone-500 uppercase text-[11px]">
                <th className="py-2 pr-3 font-semibold">Kho & Vùng</th>
                <th className="py-2 px-3 font-semibold">Khu vực / Kệ</th>
                <th className="py-2 px-3 font-semibold">Mã lô & Mặt hàng</th>
                <th className="py-2 px-3 font-semibold">Hạn dùng (FEFO)</th>
                <th className="py-2 px-3 font-semibold text-right">Tồn / Giữ / Khả dụng</th>
                <th className="py-2 pl-3 text-right font-semibold">Đi tới</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {(networkStock.data ?? []).slice(0, 50).map((item) => (
                <tr key={item.balanceId} className="hover:bg-stone-50">
                  <td className="py-2.5 pr-3">
                    <div className="font-bold text-stone-900">
                      {item.warehouseCode ? `[${item.warehouseCode}] ` : ""}
                      {item.warehouseName}
                    </div>
                    <div className="text-[11px] text-stone-500">{regionLabel(item.region)}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5">
                      {item.zoneCode ? (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900">
                          {item.zoneCode}
                        </span>
                      ) : (
                        <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500">
                          Chưa phân khu
                        </span>
                      )}
                      <span className="font-semibold text-stone-800">{item.locationCode}</span>
                    </div>
                    <div className="text-[11px] text-stone-500">
                      {item.zoneName ? `${item.zoneName} · ` : ""}
                      {item.locationName}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-stone-900">
                      {item.productName || item.productId}
                    </div>
                    <div className="text-[11px] text-stone-500 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-stone-700">{item.lotCode}</span>
                      {item.productName && item.productName !== item.productId && (
                        <span className="font-mono text-[10px] text-stone-400">
                          {item.productId}
                        </span>
                      )}
                      {item.held && (
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                          Đang cách ly
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-medium text-stone-700">{item.expiryDate}</td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="font-bold text-emerald-800">
                      {quantity(item.availableKg)} kg khả dụng
                    </div>
                    <div className="text-[11px] text-stone-500">
                      Tồn {quantity(item.quantityKg)} · Giữ {quantity(item.reservedKg)}
                    </div>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onSelectWarehouse(item.warehouseId, "stock")}
                      className="h-7 px-2.5 text-xs rounded-lg"
                    >
                      Xem tại kho
                    </Button>
                  </td>
                </tr>
              ))}
              {!networkStock.isLoading && (networkStock.data?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-stone-500">
                    Không tìm thấy lô hàng nào khớp bộ lọc trên toàn mạng lưới kho.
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
