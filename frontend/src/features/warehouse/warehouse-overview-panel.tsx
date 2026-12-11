"use client";

import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  CheckCircle2,
  ClipboardList,
  Layers,
  PackageCheck,
  ShieldAlert,
  TrendingUp,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  WarehouseErrorNotice,
  WarehouseTable,
  quantity,
  quantitySummary,
  roundKg,
} from "./warehouse-utils";
import type {
  Forecast,
  Movement,
  WarehouseDashboard,
} from "@/types/warehouse";

interface Props {
  dashboard?: WarehouseDashboard;
  dashboardPending: boolean;
  dashboardError: unknown;
  forecasts?: Forecast[];
  forecastError: unknown;
  movements?: Movement[];
  onJumpInbound: () => void;
  onJumpOutbound: () => void;
  onJumpExpiring: () => void;
  onJumpHeld: () => void;
  onJumpAlerts: () => void;
  onJumpDrafts: () => void;
  onSuggestFefo: (forecast: Forecast) => void;
}

function dayKey(iso: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function shortDay(yyyyMmDd: string) {
  const [, m, d] = yyyyMmDd.split("-");
  return `${d}/${m}`;
}

export function WarehouseOverviewPanel({
  dashboard,
  dashboardPending,
  dashboardError,
  forecasts,
  forecastError,
  movements,
  onJumpInbound,
  onJumpOutbound,
  onJumpExpiring,
  onJumpHeld,
  onJumpAlerts,
  onJumpDrafts,
  onSuggestFefo,
}: Props) {
  const dailySeries = useMemo(() => {
    if (!movements?.length) return [];
    const byDay = new Map<string, { inbound: number; outbound: number }>();
    for (const m of movements) {
      const k = dayKey(m.occurredAt);
      const cur = byDay.get(k) ?? { inbound: 0, outbound: 0 };
      if (m.type === "INBOUND" || m.type === "TRANSFER_IN") {
        cur.inbound += Math.max(0, m.deltaKg);
      } else if (m.type === "OUTBOUND" || m.type === "TRANSFER_OUT") {
        cur.outbound += Math.abs(m.deltaKg);
      }
      byDay.set(k, cur);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([day, vals]) => ({
        day,
        label: shortDay(day),
        inbound: roundKg(vals.inbound),
        outbound: roundKg(vals.outbound),
      }));
  }, [movements]);

  const healthBreakdown = useMemo(() => {
    if (!dashboard) return null;
    const total = Math.max(0, dashboard.onHandKg);
    const available = Math.max(0, Math.min(total, dashboard.availableKg));
    const reserved = Math.max(
      0,
      Math.min(total - available, dashboard.reservedKg)
    );
    const restricted = Math.max(0, roundKg(total - available - reserved));
    const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
    return {
      total,
      available,
      reserved,
      restricted,
      availablePct: pct(available),
      reservedPct: pct(reserved),
      restrictedPct: pct(restricted),
    };
  }, [dashboard]);

  const urgentItems = useMemo(() => {
    if (!dashboard) return [];
    const items: {
      key: string;
      label: string;
      detail: string;
      tone: string;
      actionLabel: string;
      onClick: () => void;
    }[] = [];
    if (dashboard.openAlerts > 0) {
      items.push({
        key: "alerts",
        label: `${dashboard.openAlerts} cảnh báo đang mở`,
        detail: "Cần rà soát nhiệt độ / tồn rủi ro",
        tone: "border-rose-200 bg-rose-50/80 text-rose-900",
        actionLabel: "Xử lý ngay",
        onClick: onJumpAlerts,
      });
    }
    if (dashboard.expiringBalances > 0) {
      items.push({
        key: "expiring",
        label: `${dashboard.expiringBalances} lô cận / quá hạn`,
        detail: "Ưu tiên xuất FEFO hoặc kiểm tra chất lượng",
        tone: "border-amber-200 bg-amber-50/85 text-amber-900",
        actionLabel: "Xem tồn cận hạn",
        onClick: onJumpExpiring,
      });
    }
    if (dashboard.draftDocuments > 0) {
      items.push({
        key: "drafts",
        label: `${dashboard.draftDocuments} phiếu nháp chờ duyệt`,
        detail: "Xác nhận để cập nhật sổ cái tồn kho",
        tone: "border-sky-200 bg-sky-50/85 text-sky-900",
        actionLabel: "Mở phiếu nháp",
        onClick: onJumpDrafts,
      });
    }
    if (dashboard.heldBalances > 0) {
      items.push({
        key: "held",
        label: `${dashboard.heldBalances} lô đang cách ly`,
        detail: "Đang khóa xuất cho tới khi giải phóng",
        tone: "border-[#E4DFD5] bg-[#F6F3EC] text-[#16261E]",
        actionLabel: "Xem lô cách ly",
        onClick: onJumpHeld,
      });
    }
    return items;
  }, [dashboard, onJumpAlerts, onJumpDrafts, onJumpExpiring, onJumpHeld]);

  const maxFlow = useMemo(
    () =>
      Math.max(
        1,
        ...dailySeries.flatMap((d) => [d.inbound, d.outbound])
      ),
    [dailySeries]
  );

  return (
    <div className="space-y-5">
      <WarehouseErrorNotice error={dashboardError} />

      {dashboardPending && (
        <div role="status" aria-label="Đang tải thống kê" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((k) => (
              <div
                key={k}
                className="space-y-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-4"
              >
                <div className="h-3 w-24 animate-pulse rounded bg-[#EFECE4]" />
                <div className="h-7 w-28 animate-pulse rounded bg-[#EFECE4]" />
                <div className="h-1.5 w-full animate-pulse rounded-full bg-[#F6F3EC]" />
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="h-52 animate-pulse rounded-2xl border border-[#E4DFD5] bg-white" />
            <div className="h-52 animate-pulse rounded-2xl border border-[#E4DFD5] bg-white" />
          </div>
        </div>
      )}

      {dashboard && (
        <>
          {/* 4 KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <article className="bento-card p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
                <span>Tồn thực tế</span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-[#166534]">
                  <Layers size={16} />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#16261E]">
                {quantity(dashboard.onHandKg)}{" "}
                <span className="font-sans text-xs font-medium text-[#576B60]">
                  kg
                </span>
              </p>
              {dashboard.capacityKg > 0 && (
                <div className="mt-3 space-y-1.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                    <div
                      className="h-full rounded-full bg-[#166534] transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          (dashboard.onHandKg / dashboard.capacityKg) * 100
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] font-medium text-[#576B60]">
                    Chiếm{" "}
                    {Math.round(
                      (dashboard.onHandKg / dashboard.capacityKg) * 100
                    )}
                    % sức chứa kho
                  </p>
                </div>
              )}
            </article>

            <article className="bento-card p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
                <span>Đang giữ cho đơn</span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-amber-50 text-[#A3630A]">
                  <PackageCheck size={16} />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#A3630A]">
                {quantity(dashboard.reservedKg)}{" "}
                <span className="font-sans text-xs font-medium text-[#576B60]">
                  kg
                </span>
              </p>
              <p className="mt-3 text-[11px] text-[#576B60]">
                Đã phân bổ FEFO chờ xuất giao
              </p>
            </article>

            <article className="bento-card p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
                <span>Khả dụng xuất ngay</span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <ArrowUpFromLine size={16} />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#166534]">
                {quantity(dashboard.availableKg)}{" "}
                <span className="font-sans text-xs font-medium text-[#576B60]">
                  kg
                </span>
              </p>
              <p className="mt-3 text-[11px] text-[#576B60]">
                Đạt chuẩn, không bị giữ hay cách ly
              </p>
            </article>

            <article className="bento-card p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#576B60]">
                <span>Sức chứa thiết kế</span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-[#F4F1EA] text-[#16261E]">
                  <WarehouseIcon size={16} />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#16261E]">
                {quantity(dashboard.capacityKg)}{" "}
                <span className="font-sans text-xs font-medium text-[#576B60]">
                  kg
                </span>
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={onJumpInbound}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <ArrowDownToLine size={11} />+{quantity(dashboard.inboundKg)} kg
                </button>
                <button
                  type="button"
                  onClick={onJumpOutbound}
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-800 hover:bg-sky-100"
                >
                  <ArrowUpFromLine size={11} />-{quantity(dashboard.outboundKg)} kg
                </button>
                {(dashboard.returnedKg ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
                    Hoàn +{quantity(dashboard.returnedKg)} kg
                  </span>
                )}
                {(dashboard.disposedKg ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium text-rose-800">
                    Hủy -{quantity(dashboard.disposedKg)} kg
                  </span>
                )}
              </div>
            </article>
          </div>

          {/* Action Center */}
          <section className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-amber-50 text-[#A3630A]">
                  <ClipboardList size={15} />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-[#16261E]">
                    Việc cần xử lý ngay
                  </h2>
                  <p className="text-xs text-[#576B60]">
                    Ưu tiên thao tác theo tình trạng thực tế của kho trong kỳ
                  </p>
                </div>
              </div>
              {!urgentItems.length && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 size={14} />
                  Kho vận hành ổn định
                </span>
              )}
            </div>
            {urgentItems.length > 0 && (
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                {urgentItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    className={`group flex flex-col justify-between rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-sm ${item.tone}`}
                  >
                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-bold">
                        {item.key === "alerts" && <ShieldAlert size={14} />}
                        {item.key === "expiring" && <AlertTriangle size={14} />}
                        {item.label}
                      </p>
                      <p className="mt-1 text-[11px] opacity-85">
                        {item.detail}
                      </p>
                    </div>
                    <span className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold group-hover:underline">
                      {item.actionLabel}
                      <ArrowRight size={12} />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 2 Visual Charts */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#16261E]">
                    Lưu lượng nhập / xuất theo ngày
                  </h2>
                  <p className="text-xs text-[#576B60]">
                    Tổng hợp các ngày phát sinh giao dịch gần nhất trong kỳ lọc
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-medium text-[#576B60]">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-full bg-[#166534]" />
                    Nhập
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-full bg-sky-600" />
                    Xuất
                  </span>
                </div>
              </div>
              {dailySeries.length === 0 ? (
                <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-[#E4DFD5] bg-[#FBF9F5] text-xs text-[#576B60]">
                  Chưa có biến động nhập/xuất trong khoảng ngày đã chọn.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${Math.max(360, dailySeries.length * 56 + 32)} 180`}
                    className="h-44 w-full min-w-[320px]"
                    role="img"
                    aria-label="Biểu đồ cột nhập và xuất kho theo ngày"
                  >
                    {[0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = 142 - ratio * 114;
                      return (
                        <line
                          key={ratio}
                          x1={16}
                          x2={Math.max(344, dailySeries.length * 56 + 16)}
                          y1={y}
                          y2={y}
                          stroke="#EFECE4"
                          strokeDasharray="3 3"
                        />
                      );
                    })}
                    {dailySeries.map((d, idx) => {
                      const x = 24 + idx * 56;
                      const inH = Math.max(
                        d.inbound > 0 ? 4 : 0,
                        (d.inbound / maxFlow) * 114
                      );
                      const outH = Math.max(
                        d.outbound > 0 ? 4 : 0,
                        (d.outbound / maxFlow) * 114
                      );
                      return (
                        <g key={d.day}>
                          <rect
                            x={x}
                            y={142 - inH}
                            width={16}
                            height={inH}
                            rx={4}
                            fill="#166534"
                          >
                            <title>{`${d.label}: Nhập ${quantity(d.inbound)} kg`}</title>
                          </rect>
                          <rect
                            x={x + 19}
                            y={142 - outH}
                            width={16}
                            height={outH}
                            rx={4}
                            fill="#0284C7"
                          >
                            <title>{`${d.label}: Xuất ${quantity(d.outbound)} kg`}</title>
                          </rect>
                          <text
                            x={x + 17}
                            y={162}
                            textAnchor="middle"
                            fontSize="10"
                            fill="#576B60"
                          >
                            {d.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
              <div className="mb-3">
                <h2 className="text-sm font-bold text-[#16261E]">
                  Cơ cấu & sức khỏe tồn kho
                </h2>
                <p className="text-xs text-[#576B60]">
                  Phân bổ khối lượng đang lưu trong kho theo trạng thái sẵn sàng
                </p>
              </div>
              {!healthBreakdown || healthBreakdown.total === 0 ? (
                <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-[#E4DFD5] bg-[#FBF9F5] text-xs text-[#576B60]">
                  Kho hiện chưa có tồn hàng.
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <div className="flex h-4 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                    {healthBreakdown.available > 0 && (
                      <div
                        className="h-full bg-[#166534]"
                        style={{ width: `${healthBreakdown.availablePct}%` }}
                        title={`Khả dụng: ${quantity(healthBreakdown.available)} kg`}
                      />
                    )}
                    {healthBreakdown.reserved > 0 && (
                      <div
                        className="h-full bg-[#D97706]"
                        style={{ width: `${healthBreakdown.reservedPct}%` }}
                        title={`Đang giữ đơn: ${quantity(healthBreakdown.reserved)} kg`}
                      />
                    )}
                    {healthBreakdown.restricted > 0 && (
                      <div
                        className="h-full bg-[#DC2626]"
                        style={{ width: `${healthBreakdown.restrictedPct}%` }}
                        title={`Cách ly / hết hạn: ${quantity(healthBreakdown.restricted)} kg`}
                      />
                    )}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900">
                        <span className="size-2 rounded-full bg-[#166534]" />
                        Khả dụng
                      </span>
                      <p className="mt-1 font-mono text-base font-bold text-emerald-950">
                        {quantity(healthBreakdown.available)} kg
                      </p>
                      <p className="text-[11px] text-emerald-800">
                        {healthBreakdown.availablePct}% tổng tồn
                      </p>
                    </div>
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                        <span className="size-2 rounded-full bg-[#D97706]" />
                        Giữ cho đơn
                      </span>
                      <p className="mt-1 font-mono text-base font-bold text-amber-950">
                        {quantity(healthBreakdown.reserved)} kg
                      </p>
                      <p className="text-[11px] text-amber-800">
                        {healthBreakdown.reservedPct}% tổng tồn
                      </p>
                    </div>
                    <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-900">
                        <span className="size-2 rounded-full bg-[#DC2626]" />
                        Cách ly / Hạn
                      </span>
                      <p className="mt-1 font-mono text-base font-bold text-rose-950">
                        {quantity(healthBreakdown.restricted)} kg
                      </p>
                      <p className="text-[11px] text-rose-800">
                        {healthBreakdown.restrictedPct}% tổng tồn
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Consumption Forecast */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-50 text-[#166534]">
              <TrendingUp size={15} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#16261E]">
                Ước tính tiêu thụ từ lịch sử xuất (14 ngày)
              </h2>
              <p className="text-xs text-[#576B60]">
                Cần tối thiểu 3 biến động xuất kho để tính tốc độ tiêu thụ gợi ý
              </p>
            </div>
          </div>
        </div>
        <WarehouseErrorNotice error={forecastError} />
        <WarehouseTable
          head={[
            "Sản phẩm",
            "Khả dụng (kg)",
            "Xuất TB/ngày",
            "Ngày xuất hết",
            "Đánh giá",
            "Thao tác nhanh",
          ]}
          numericCols={[1, 2, 3]}
          empty={!forecasts?.length}
        >
          {forecasts?.map((f) => {
            const insufficientHistory = f.recommendation
              .toLowerCase()
              .includes("chưa đủ lịch sử");
            return (
              <tr key={f.productId}>
                <td className="font-semibold text-[#16261E]">
                  {f.productName || f.productId}
                </td>
                <td className="text-right font-mono tabular-nums">
                  {quantitySummary(f.availableKg)}
                </td>
                <td className="text-right font-mono tabular-nums text-[#576B60]">
                  {f.dailyOutboundKg > 0
                    ? `${quantitySummary(f.dailyOutboundKg)} kg/ngày`
                    : "—"}
                </td>
                <td className="text-right font-mono tabular-nums">
                  {f.daysToClear != null ? `${f.daysToClear} ngày` : "—"}
                </td>
                <td>
                  {insufficientHistory ? (
                    <span
                      title={f.recommendation}
                      className="inline-flex items-center rounded-full border border-[#E4DFD5] bg-[#F6F3EC] px-2.5 py-0.5 text-[11px] font-medium text-[#576B60]"
                    >
                      Chưa đủ dữ liệu (&lt;3 lần xuất)
                    </span>
                  ) : (
                    <span className="text-xs text-[#16261E]">
                      {f.recommendation}
                    </span>
                  )}
                </td>
                <td>
                  {f.availableKg > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="whitespace-nowrap"
                      onClick={() => onSuggestFefo(f)}
                    >
                      Đề xuất FEFO
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </WarehouseTable>
      </section>
    </div>
  );
}
