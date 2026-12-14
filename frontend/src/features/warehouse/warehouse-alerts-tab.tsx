"use client";

import { useMemo } from "react";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ALERT_TYPE_LABELS,
  WarehouseErrorNotice,
  WarehouseStatusBadge,
  WarehouseTable,
} from "./warehouse-utils";
import type { RiskAlert, RiskRule } from "@/types/warehouse";

interface Props {
  alerts: RiskAlert[];
  rules?: RiskRule;
  alertsError: unknown;
  rulesError: unknown;
  busy: boolean;
  statusFilter: string;
  locationLabel?: (locationId: string) => string;
  onStatusFilterChange: (next: string) => void;
  onRefreshAlerts: () => void;
  onReconcileEndOfDay: () => void;
  onConfigureRules: () => void;
  onActAlert: (alert: RiskAlert, targetStatus: "ACKNOWLEDGED" | "RESOLVED") => void;
  onViewHistory: (alertId: string) => void;
}

const FILTER_OPTIONS = [
  ["ALL", "Tất cả"],
  ["OPEN_ALL", "Chưa hoàn tất"],
  ["OPEN", "Chưa xử lý"],
  ["ACKNOWLEDGED", "Đang xử lý"],
  ["RESOLVED", "Đã xử lý"],
] as const;

export function WarehouseAlertsTab({
  alerts,
  rules,
  alertsError,
  rulesError,
  busy,
  statusFilter,
  locationLabel,
  onStatusFilterChange,
  onRefreshAlerts,
  onReconcileEndOfDay,
  onConfigureRules,
  onActAlert,
  onViewHistory,
}: Props) {
  const counts = useMemo(() => {
    let open = 0;
    let ack = 0;
    let resolved = 0;
    for (const a of alerts) {
      if (a.status === "OPEN") open += 1;
      else if (a.status === "ACKNOWLEDGED") ack += 1;
      else if (a.status === "RESOLVED") resolved += 1;
    }
    return {
      ALL: alerts.length,
      OPEN_ALL: alerts.length - resolved,
      OPEN: open,
      ACKNOWLEDGED: ack,
      RESOLVED: resolved,
    };
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (statusFilter === "OPEN_ALL") return a.status !== "RESOLVED";
      if (statusFilter !== "ALL") return a.status === statusFilter;
      return true;
    });
  }, [alerts, statusFilter]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={onRefreshAlerts}>
            Quét cảnh báo
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={onReconcileEndOfDay}
          >
            Đối soát cuối ngày
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!rules}
            onClick={onConfigureRules}
          >
            Cấu hình ngưỡng
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map(([statusKey, label]) => {
            const active = statusFilter === statusKey;
            const count = counts[statusKey];
            return (
              <button
                key={statusKey}
                type="button"
                onClick={() => onStatusFilterChange(statusKey)}
                className={
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition " +
                  (active
                    ? "border-[#166534] bg-[#166534] text-white shadow-2xs"
                    : "border-[#E4DFD5] bg-[#FBF9F5] text-[#45564D] hover:bg-[#F4F1EA]")
                }
              >
                <span>{label}</span>
                {count > 0 && (
                  <span
                    className={
                      "rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums " +
                      (active
                        ? "bg-white/20 text-white"
                        : "bg-[#EFECE4] text-[#45564D]")
                    }
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <WarehouseErrorNotice error={alertsError} />
      <WarehouseErrorNotice error={rulesError} />

      <WarehouseTable
        head={["Mức độ", "Loại", "Vị trí / Khu", "Nội dung", "Trạng thái", "Thao tác"]}
        empty={!filteredAlerts.length}
      >
        {filteredAlerts.map((a) => (
          <tr key={a.id}>
            <td>
              <span
                className={
                  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " +
                  (a.severity === "CRITICAL"
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : a.severity === "HIGH"
                      ? "border-orange-200 bg-orange-50 text-orange-800"
                      : "border-amber-200 bg-amber-50 text-amber-800")
                }
              >
                <ShieldAlert size={12} aria-hidden="true" />
                {{
                  CRITICAL: "Khẩn cấp",
                  HIGH: "Cao",
                  MEDIUM: "Trung bình",
                }[a.severity] ?? a.severity}
              </span>
            </td>
            <td className="whitespace-nowrap font-medium text-[#16261E]">
              {ALERT_TYPE_LABELS[a.type] ?? a.type}
            </td>
            <td className="whitespace-nowrap text-xs font-medium text-[#45564D]">
              {a.locationId && locationLabel ? locationLabel(a.locationId) : "Toàn kho"}
            </td>
            <td className="text-[#16261E]">{a.message}</td>
            <td>
              <WarehouseStatusBadge value={a.status} />
            </td>
            <td>
              <div className="flex flex-wrap items-center gap-1.5">
                {a.status !== "RESOLVED" &&
                  (["ACKNOWLEDGED", "RESOLVED"] as const).map((status) => (
                    <Button
                      key={status}
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => onActAlert(a, status)}
                    >
                      {status === "RESOLVED" ? "Hoàn tất" : "Tiếp nhận"}
                    </Button>
                  ))}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2.5 text-xs text-[#576B60] hover:text-[#16261E]"
                  onClick={() => onViewHistory(a.id)}
                >
                  Lịch sử
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </WarehouseTable>
    </div>
  );
}
