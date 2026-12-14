"use client";

import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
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
  onQuickDocument?: (
    type: "OUTBOUND" | "TRANSFER" | "ADJUSTMENT" | "DISPOSAL",
    balance: Balance
  ) => void;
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
  onQuickDocument,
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
        b.expiryDate < todayIso
          ? b.held
            ? "Quá hạn · Cách ly"
            : "Hết hạn"
          : b.held
            ? "Cách ly"
            : "Bình thường",
      ])
    );
  }

  return (
    <>
      <WarehouseErrorNotice error={stockError} />
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
        <div className="relative min-w-[220px] max-w-sm flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#576B60]"
            aria-hidden="true"
          />
          <Input
            aria-label="Tìm tồn theo lô, sản phẩm hoặc vị trí"
            className="h-8 bg-[#FBF9F5] pl-8 text-xs"
            value={stockSearch}
            maxLength={150}
            onChange={(e) => onStockSearchChange(e.target.value)}
            placeholder="Tìm lô, sản phẩm, vị trí…"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {zones.length > 0 && (
            <select
              aria-label="Lọc theo khu vực"
              value={zoneFilter}
              onChange={(e) => {
                setZoneFilter(e.target.value);
                setLocationFilter("ALL");
              }}
              className="h-8 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs font-medium text-[#16261E] outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/15"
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
              aria-label="Lọc theo kệ"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="h-8 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs font-medium text-[#16261E] outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/15"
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
              ["EXPIRING", "Sắp / quá hạn"],
              ["HELD", "Cách ly"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onFilterModeChange(mode)}
              className={
                "h-8 rounded-full border px-3 text-xs font-semibold transition " +
                (filterMode === mode
                  ? "border-[#166534] bg-[#166534] text-white shadow-2xs"
                  : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]")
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
            className="h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <Download size={13} />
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
        {filteredRows.map((b) => {
          const isExpired = b.expiryDate < todayIso;
          return (
          <tr key={b.id}>
            <td>
              <span className="font-semibold text-[#16261E]">
                {b.productName || b.productId}
              </span>
              <span className="block font-mono text-xs text-[#576B60]">
                {b.lotCode}
              </span>
            </td>
            <td className="text-[#16261E]">{locationLabel(b.locationId)}</td>
            <td>
              <span
                className={
                  "inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold " +
                  (isExpired
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : b.expiryDate <= expiryCutoffIso
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]")
                }
              >
                {b.expiryDate}
              </span>
            </td>
            <td className="text-right font-mono tabular-nums text-[#16261E]">
              {quantity(b.quantityKg)}
              <span className="text-[#576B60]"> / {quantity(b.reservedKg)}</span>
            </td>
            <td
              className={
                "text-right font-mono font-semibold tabular-nums " +
                (isExpired
                  ? "text-rose-700"
                  : b.availableKg <= 0
                    ? "text-[#576B60]"
                    : "text-[#166534]")
              }
            >
              {quantity(b.availableKg)}
            </td>
            <td>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={
                    "inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " +
                    (isExpired
                      ? "border-rose-300 bg-rose-100 text-rose-900"
                      : b.held
                        ? "border-rose-200 bg-rose-50 text-rose-800"
                        : "border-emerald-200 bg-emerald-50 text-[#166534]")
                  }
                >
                  {isExpired
                    ? b.held
                      ? "Quá hạn · Cách ly"
                      : "Hết hạn"
                    : b.held
                      ? "Cách ly"
                      : "Bình thường"}
                </span>
                {canOperate && (
                  <div className="flex flex-wrap items-center gap-1">
                    {isExpired ? (
                      onQuickDocument &&
                      b.quantityKg > 0 && (
                        <Button
                          className="h-7 whitespace-nowrap border-rose-200 bg-rose-50 px-2 text-xs text-rose-800 hover:bg-rose-100"
                          size="sm"
                          variant="secondary"
                          onClick={() => onQuickDocument("DISPOSAL", b)}
                        >
                          Xuất hủy
                        </Button>
                      )
                    ) : (
                      <>
                        <Button
                          className="h-7 whitespace-nowrap px-2 text-xs"
                          size="sm"
                          variant="secondary"
                          onClick={() => onInspect(b)}
                        >
                          {b.held ? "Giải phóng" : "Cách ly"}
                        </Button>
                        {onQuickDocument && !b.held && b.availableKg > 0 && (
                          <>
                            <Button
                              className="h-7 whitespace-nowrap px-2 text-xs"
                              size="sm"
                              variant="secondary"
                              onClick={() => onQuickDocument("TRANSFER", b)}
                            >
                              Chuyển kệ
                            </Button>
                            <Button
                              className="h-7 whitespace-nowrap px-2 text-xs text-[#166534] hover:bg-emerald-50 hover:text-[#166534]"
                              size="sm"
                              variant="ghost"
                              onClick={() => onQuickDocument("OUTBOUND", b)}
                            >
                              Xuất
                            </Button>
                          </>
                        )}
                      </>
                    )}
                    {onQuickDocument && (
                      <Button
                        className="h-7 whitespace-nowrap px-2 text-xs text-[#576B60] hover:text-[#16261E]"
                        size="sm"
                        variant="ghost"
                        onClick={() => onQuickDocument("ADJUSTMENT", b)}
                      >
                        Điều chỉnh
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </td>
          </tr>
          );
        })}
      </WarehouseTable>

      <div className="flex items-center justify-end gap-2 text-xs text-[#576B60]">
        <span className="mr-1 tabular-nums">
          Trang {stockPage + 1} ·{" "}
          {filteredRows.length !== rows.length
            ? `${filteredRows.length}/${rows.length}`
            : rows.length}{" "}
          dòng
        </span>
        <Button
          size="sm"
          variant="secondary"
          className="h-8 px-3 text-xs"
          disabled={stockPage === 0}
          onClick={() => onStockPageChange(stockPage - 1)}
        >
          Trước
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="h-8 px-3 text-xs"
          disabled={!hasNext}
          onClick={() => onStockPageChange(stockPage + 1)}
        >
          Sau
        </Button>
      </div>

      <div className="space-y-2.5 pt-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#16261E]">
            Lịch sử kiểm tra
          </h2>
          {inspections.length > 0 && (
            <span className="rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#576B60]">
              {inspections.length}
            </span>
          )}
        </div>
        <WarehouseErrorNotice error={inspectionsError} />
        <WarehouseTable
          head={["Thời gian", "Lô", "Kết quả", "Ghi nhận", "Người thực hiện"]}
          empty={!inspections.length}
        >
          {inspections.map((i) => (
            <tr key={i.id}>
              <td className="whitespace-nowrap text-xs tabular-nums text-[#576B60]">
                {formatTime(i.createdAt)}
              </td>
              <td className="font-mono text-xs font-medium text-[#16261E]">
                {inspectionLotCode(i.balanceId)}
              </td>
              <td>
                <span
                  className={
                    "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                    (i.held
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : "border-emerald-200 bg-emerald-50 text-[#166534]")
                  }
                >
                  {i.held ? "Cách ly" : "Giải phóng"}
                </span>
              </td>
              <td className="text-[#16261E]">{i.note || "—"}</td>
              <td className="text-xs text-[#576B60]">{i.actor}</td>
            </tr>
          ))}
        </WarehouseTable>
      </div>
    </>
  );
}
