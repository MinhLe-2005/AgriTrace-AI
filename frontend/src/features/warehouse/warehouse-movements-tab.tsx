"use client";

import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MOVEMENT_LABELS,
  WarehouseErrorNotice,
  WarehouseTable,
  downloadCsv,
  formatTime,
  quantity,
} from "./warehouse-utils";
import type { Movement } from "@/types/warehouse";

interface LotMeta {
  productId?: string;
  productName?: string;
  lotCode?: string;
}

interface Props {
  warehouseName?: string;
  movements: Movement[];
  error: unknown;
  locationLabel: (locationId: string) => string;
  getLotMeta: (lotId: string) => LotMeta | undefined;
}

type DirectionFilter = "ALL" | "IN" | "OUT" | "OTHER";

const DIRECTION_FILTERS: readonly [DirectionFilter, string][] = [
  ["ALL", "Tất cả"],
  ["IN", "Nhập (+)"],
  ["OUT", "Xuất (-)"],
  ["OTHER", "Kiểm kê / Điều chỉnh"],
];

export function WarehouseMovementsTab({
  warehouseName,
  movements,
  error,
  locationLabel,
  getLotMeta,
}: Props) {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [directionFilter, setDirectionFilter] =
    useState<DirectionFilter>("ALL");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({
    key: "occurredAt",
    dir: "desc",
  });
  function toggleSort(key: string) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "occurredAt" ? "desc" : "asc" }
    );
  }

  const filteredMovements = useMemo(() => {
    const q = debouncedSearch.trim().toLocaleLowerCase("vi");
    const base = movements.filter((m) => {
      if (directionFilter === "IN" && m.deltaKg <= 0) return false;
      if (directionFilter === "OUT" && m.deltaKg >= 0) return false;
      if (
        directionFilter === "OTHER" &&
        m.type !== "COUNT" &&
        m.type !== "ADJUSTMENT"
      )
        return false;
      if (!q) return true;
      const meta = getLotMeta(m.lotId);
      const haystack = [
        meta?.lotCode ?? m.lotId,
        meta?.productName ?? "",
        meta?.productId ?? "",
        locationLabel(m.locationId),
        m.actor,
        MOVEMENT_LABELS[m.type]?.label ?? m.type,
      ]
        .join(" ")
        .toLocaleLowerCase("vi");
      return haystack.includes(q);
    });
    const copy = [...base];
    copy.sort((a, b) => {
      const mul = sort.dir === "asc" ? 1 : -1;
      if (sort.key === "deltaKg") return (a.deltaKg - b.deltaKg) * mul;
      return a.occurredAt.localeCompare(b.occurredAt) * mul;
    });
    return copy;
  }, [movements, directionFilter, debouncedSearch, getLotMeta, locationLabel, sort]);

  function handleExportCsv() {
    downloadCsv(
      `nhat-ky-kho-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Kho",
        "Thời gian",
        "Mã lô",
        "Sản phẩm",
        "Vị trí",
        "Loại biến động",
        "Biến động (kg)",
        "Tồn sau (kg)",
        "Người thực hiện",
      ],
      filteredMovements.map((m) => {
        const meta = getLotMeta(m.lotId);
        return [
          warehouseName ?? "",
          formatTime(m.occurredAt),
          meta?.lotCode ?? m.lotId.slice(0, 8),
          meta?.productName || meta?.productId || "",
          locationLabel(m.locationId),
          MOVEMENT_LABELS[m.type]?.label ?? m.type,
          m.deltaKg,
          m.balanceAfterKg,
          m.actor,
        ];
      })
    );
  }

  return (
    <div className="space-y-3.5">
      <WarehouseErrorNotice error={error} />
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3 shadow-2xs">
        <div className="relative min-w-[240px] max-w-sm flex-1">
          <Search
            size={14}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#576B60]"
          />
          <Input
            aria-label="Tìm nhật ký kho"
            value={search}
            maxLength={120}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã lô, sản phẩm, vị trí, người thao tác…"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {DIRECTION_FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDirectionFilter(key)}
              className={
                "rounded-full border px-3 py-1 text-xs font-semibold transition " +
                (directionFilter === key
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
            disabled={!filteredMovements.length}
            onClick={handleExportCsv}
            className="ml-1 h-8 whitespace-nowrap px-3 text-xs"
          >
            <Download size={13} aria-hidden="true" />
            Xuất CSV
          </Button>
        </div>
      </div>

      <WarehouseTable
        head={[
          "Thời gian",
          "Lô / vị trí",
          "Loại",
          "Biến động (kg)",
          "Tồn sau (kg)",
          "Người thực hiện",
        ]}
        numericCols={[3, 4]}
        sortKeys={["occurredAt", undefined, undefined, "deltaKg", undefined, undefined]}
        sort={sort}
        onSort={toggleSort}
        empty={!filteredMovements.length}
      >
        {filteredMovements.map((m) => {
          const meta = getLotMeta(m.lotId);
          return (
            <tr key={m.id}>
              <td className="whitespace-nowrap font-mono text-xs text-[#576B60]">
                {formatTime(m.occurredAt)}
              </td>
              <td className="text-[#16261E]">
                <span className="font-mono font-semibold">
                  {meta?.lotCode ?? m.lotId.slice(0, 8)}
                </span>{" "}
                <span className="text-[#576B60]">/ {locationLabel(m.locationId)}</span>
                {(meta?.productName || meta?.productId) && (
                  <span className="block text-[11px] text-[#576B60]">
                    {meta.productName || meta.productId}
                  </span>
                )}
              </td>
              <td>
                <span
                  className={
                    "inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " +
                    (MOVEMENT_LABELS[m.type]?.cls ??
                      "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]")
                  }
                >
                  {MOVEMENT_LABELS[m.type]?.label ?? m.type}
                </span>
              </td>
              <td
                className={
                  "text-right font-mono font-semibold tabular-nums " +
                  (m.deltaKg > 0
                    ? "text-[#166534]"
                    : m.deltaKg < 0
                      ? "text-rose-700"
                      : "text-[#576B60]")
                }
              >
                {m.deltaKg > 0 ? "+" : ""}
                {quantity(m.deltaKg)}
              </td>
              <td className="text-right font-mono tabular-nums text-[#16261E]">
                {quantity(m.balanceAfterKg)}
              </td>
              <td className="text-[#45564D]">{m.actor}</td>
            </tr>
          );
        })}
      </WarehouseTable>
    </div>
  );
}
