"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  WarehouseErrorNotice,
  WarehouseTable,
  downloadCsv,
  formatTime,
  quantity,
} from "./warehouse-utils";
import type { Balance, Inspection, StorageLocation, WarehouseZone } from "@/types/warehouse";

export type StockFilterMode = "ALL" | "EXPIRING" | "HELD";

interface Props {
  warehouseName?: string;
  canOperate?: boolean;
  rows: Balance[];
  hasNext?: boolean;
  stockLoaded: boolean;
  stockError: unknown;
  inspections: Inspection[];
  inspectionsError: unknown;
  stockPage: number;
  onStockPageChange: (page: number) => void;
  stockSearch: string;
  onStockSearchChange: (search: string) => void;
  filterMode: StockFilterMode;
  onFilterModeChange: (mode: StockFilterMode) => void;
  todayIso: string;
  expiryCutoffIso: string;
  zones?: WarehouseZone[];
  locations?: StorageLocation[];
  locationLabel: (locationId: string) => string;
  inspectionLotCode: (balanceId: string) => string;
  onInspect: (balance: Balance) => void;
}

export function WarehouseStockTab({
  warehouseName,
  canOperate = true,
  rows,
  hasNext,
  stockLoaded,
  stockError,
  inspections,
  inspectionsError,
  stockPage,
  onStockPageChange,
  stockSearch,
  onStockSearchChange,
  filterMode,
  onFilterModeChange,
  todayIso,
  expiryCutoffIso,
  zones = [],
  locations = [],
  locationLabel,
  inspectionLotCode,
  onInspect,
}: Props) {
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const [locationFilter, setLocationFilter] = useState<string>("ALL");
  const locationById = useMemo(
    () => new Map(locations.map((l) => [l.id, l])),
    [locations]
  );
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({
    key: "expiryDate",
    dir: "asc",
  });
  function toggleSort(key: string) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    );
  }
  const filteredRows = useMemo(() => {
    const base =
      filterMode === "HELD"
        ? rows.filter((b) => b.held)
        : filterMode === "EXPIRING"
          ? rows.filter((b) => b.quantityKg > 0 && b.expiryDate <= expiryCutoffIso)
          : rows;
    const scoped = base.filter((b) => {
      if (locationFilter !== "ALL" && b.locationId !== locationFilter) return false;
      if (zoneFilter !== "ALL") {
        const loc = locationById.get(b.locationId);
        if (zoneFilter === "UNASSIGNED") return !loc?.zoneId;
        return loc?.zoneId === zoneFilter;
      }
      return true;
    });
    const copy = [...scoped];
    copy.sort((a, b) => {
      const mul = sort.dir === "asc" ? 1 : -1;
      if (sort.key === "availableKg") return (a.availableKg - b.availableKg) * mul;
      return a.expiryDate.localeCompare(b.expiryDate) * mul;
    });
    return copy;
  }, [rows, filterMode, expiryCutoffIso, sort, zoneFilter, locationFilter, locationById]);

  function handleExportCsv() {
    downloadCsv(
      `ton-kho-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Kho",
        "Mã lô",
        "Sản phẩm",
        "Vị trí",
        "Hạn dùng",
        "Tồn thực tế (kg)",
        "Giữ cho đơn (kg)",
        "Khả dụng (kg)",
        "Chất lượng",
      ],
      filteredRows.map((b) => [
        warehouseName ?? "",
        b.lotCode,
        b.productName || b.productId,
        locationLabel(b.locationId),
        b.expiryDate,
        b.quantityKg,
        b.reservedKg,
        b.availableKg,
        b.held ? "Cách ly" : "Bình thường",
      ])
    );
  }

  return (
    <>
      <WarehouseErrorNotice error={stockError} />
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
        <label className="block min-w-[240px] max-w-md flex-1 space-y-1 text-xs font-medium text-[#576B60]">
          <span>Tìm tồn theo lô, sản phẩm hoặc vị trí</span>
          <Input
            value={stockSearch}
            maxLength={150}
            onChange={(e) => onStockSearchChange(e.target.value)}
            placeholder="Nhập tên hoặc mã…"
          />
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          {zones.length > 0 && (
            <select
              value={zoneFilter}
              onChange={(e) => {
                setZoneFilter(e.target.value);
                setLocationFilter("ALL");
              }}
              className="h-8 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs font-medium text-[#45564D]"
            >
              <option value="ALL">Tất cả khu vực</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  Khu {z.code} · {z.name}
                </option>
              ))}
              <option value="UNASSIGNED">Chưa phân khu</option>
            </select>
          )}
          {locations.length > 0 && (
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="h-8 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs font-medium text-[#45564D]"
            >
              <option value="ALL">Tất cả kệ</option>
              {locations
                .filter((l) =>
                  zoneFilter === "ALL"
                    ? true
                    : zoneFilter === "UNASSIGNED"
                      ? !l.zoneId
                      : l.zoneId === zoneFilter
                )
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · {l.name}
                  </option>
                ))}
            </select>
          )}
          {(
            [
              ["ALL", "Tất cả"],
              ["EXPIRING", "Sắp hết / quá hạn"],
              ["HELD", "Đang cách ly"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onFilterModeChange(mode)}
              className={
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition " +
                (filterMode === mode
                  ? "border-[#166534] bg-[#166534] text-white shadow-2xs"
                  : "border-[#E4DFD5] bg-[#FBF9F5] text-[#45564D] hover:bg-[#F4F1EA]")
              }
            >
              {label}
            </button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!filteredRows.length}
            onClick={handleExportCsv}
            className="ml-1 whitespace-nowrap"
          >
            <Download size={14} />
            Xuất CSV
          </Button>
        </div>
      </div>

      <WarehouseTable
        head={[
          "Lô",
          "Vị trí",
          "Hạn dùng",
          "Tồn / Giữ (kg)",
          "Khả dụng (kg)",
          "Chất lượng",
        ]}
        numericCols={[3, 4]}
        sortKeys={[undefined, undefined, "expiryDate", undefined, "availableKg", undefined]}
        sort={sort}
        onSort={toggleSort}
        empty={stockLoaded && !filteredRows.length}
      >
        {filteredRows.map((b) => (
          <tr key={b.id}>
            <td>
              <span className="font-semibold text-slate-900">
                {b.productName || b.productId}
              </span>
              <span className="block font-mono text-xs text-slate-500">
                {b.lotCode}
              </span>
            </td>
            <td>{locationLabel(b.locationId)}</td>
            <td>
              <span
                className={
                  "inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold " +
                  (b.expiryDate < todayIso
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : b.expiryDate <= expiryCutoffIso
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]")
                }
              >
                {b.expiryDate}
              </span>
            </td>
            <td className="text-right font-mono tabular-nums">
              {quantity(b.quantityKg)} / {quantity(b.reservedKg)}
            </td>
            <td className="text-right font-mono font-semibold tabular-nums text-emerald-800">
              {quantity(b.availableKg)}
            </td>
            <td>
              <span>{b.held ? "Cách ly" : "Chưa cách ly"}</span>
              {canOperate && (
                <Button
                  className="ml-2 whitespace-nowrap"
                  size="sm"
                  variant="secondary"
                  onClick={() => onInspect(b)}
                >
                  {b.held ? "Giải phóng" : "Cách ly"}
                </Button>
              )}
            </td>
          </tr>
        ))}
      </WarehouseTable>

      <div className="flex items-center justify-end gap-3 text-sm">
        <span>
          {filteredRows.length !== rows.length
            ? `${filteredRows.length} / ${rows.length} dòng (trang ${stockPage + 1})`
            : `${rows.length} dòng trên trang ${stockPage + 1}`}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={stockPage === 0}
          onClick={() => onStockPageChange(stockPage - 1)}
        >
          Tồn trước
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!hasNext}
          onClick={() => onStockPageChange(stockPage + 1)}
        >
          Tồn sau
        </Button>
      </div>

      <h2 className="font-semibold">Lịch sử kiểm tra</h2>
      <WarehouseErrorNotice error={inspectionsError} />
      <WarehouseTable
        head={["Thời gian", "Lô", "Kết quả", "Ghi nhận", "Người thực hiện"]}
        empty={!inspections.length}
      >
        {inspections.map((i) => (
          <tr key={i.id}>
            <td>{formatTime(i.createdAt)}</td>
            <td>{inspectionLotCode(i.balanceId)}</td>
            <td>{i.held ? "Cách ly" : "Giải phóng"}</td>
            <td>{i.note}</td>
            <td>{i.actor}</td>
          </tr>
        ))}
      </WarehouseTable>
    </>
  );
}
