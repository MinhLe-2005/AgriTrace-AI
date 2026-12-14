"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, ShieldAlert, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { warehouseService } from "@/services/warehouse.service";
import { getApiErrorMessage } from "@/lib/api";
import { toast } from "@/stores/toast-store";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { WarehouseErrorNotice, formatTime } from "./warehouse-utils";
import type { ManagerOption, WarehouseAccessRole } from "@/types/warehouse";

interface Props {
  warehouseId: string;
  warehouseName?: string;
  canManageAssignments: boolean;
  eligibleStaff: ManagerOption[];
}

const ROLE_META: Record<
  WarehouseAccessRole,
  { label: string; desc: string; cls: string }
> = {
  MANAGER: {
    label: "Quản lý kho",
    desc: "Toàn quyền kho, cấu hình khu/kệ & phân quyền nhân sự",
    cls: "border-purple-200 bg-purple-50 text-purple-900",
  },
  OPERATOR: {
    label: "Vận hành",
    desc: "Lập/duyệt phiếu kho, kiểm kê, KCS & xử lý cảnh báo",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-900",
  },
  VIEWER: {
    label: "Chỉ xem",
    desc: "Xem tồn kho, sơ đồ mặt bằng, biểu đồ IoT và nhật ký",
    cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]",
  },
};

const ACTION_LABELS: Record<string, string> = {
  ACCESS_DENIED: "Chặn 403",
  ASSIGNMENT_UPSERT: "Cấp/đổi quyền",
  ASSIGNMENT_REMOVE: "Gỡ quyền",
  WAREHOUSE_CREATE: "Tạo kho",
  WAREHOUSE_UPDATE: "Sửa kho",
  WAREHOUSE_STATUS_CHANGE: "Đổi trạng thái",
};

export function WarehouseAccessPanel({
  warehouseId,
  warehouseName,
  canManageAssignments,
  eligibleStaff,
}: Props) {
  const client = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRole, setSelectedRole] =
    useState<WarehouseAccessRole>("OPERATOR");
  const [saving, setSaving] = useState(false);

  const assignmentsQuery = useQuery({
    queryKey: ["warehouse", warehouseId, "assignments"],
    queryFn: () => warehouseService.assignments(warehouseId),
    enabled: !!warehouseId && canManageAssignments,
    retry: false,
  });

  const securityAuditQuery = useQuery({
    queryKey: ["warehouse", warehouseId, "security-audit"],
    queryFn: () => warehouseService.securityAudit(warehouseId),
    enabled: !!warehouseId && canManageAssignments,
    retry: false,
  });

  if (!canManageAssignments) {
    return (
      <section className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#16261E]">
          <ShieldCheck size={16} className="text-[#166534]" aria-hidden="true" />
          Phân quyền nhân sự
        </div>
        <p className="mt-1 text-xs text-[#576B60]">
          Chỉ Quản trị viên hoặc Quản lý kho mới có quyền quản lý phân quyền tại{" "}
          <strong className="font-semibold text-[#16261E]">
            {warehouseName || "kho này"}
          </strong>
          .
        </p>
      </section>
    );
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    if (!selectedUserId) {
      toast.error("Vui lòng chọn tài khoản nhân sự.");
      return;
    }
    setSaving(true);
    try {
      await warehouseService.upsertAssignment(warehouseId, {
        userId: selectedUserId,
        accessRole: selectedRole,
      });
      toast.success("Đã cập nhật phân quyền nhân sự.");
      setSelectedUserId("");
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "assignments"],
      });
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "security-audit"],
      });
      await client.invalidateQueries({ queryKey: ["warehouse", "my-access"] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể lưu phân quyền."));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(userId: string, fullName: string) {
    setSaving(true);
    try {
      await warehouseService.removeAssignment(warehouseId, userId);
      toast.success(`Đã gỡ quyền của ${fullName}.`);
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "assignments"],
      });
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "security-audit"],
      });
      await client.invalidateQueries({ queryKey: ["warehouse", "my-access"] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể gỡ phân quyền."));
    } finally {
      setSaving(false);
    }
  }

  const rows = assignmentsQuery.data ?? [];
  const auditLogs = securityAuditQuery.data ?? [];

  return (
    <section className="space-y-3.5 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-[#16261E]">
          <ShieldCheck size={16} className="text-[#166534]" aria-hidden="true" />
          Phân quyền nhân sự · {warehouseName || "Kho"}
        </h3>
        <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#576B60]">
          {rows.length} nhân sự
        </span>
      </div>

      <form
        onSubmit={handleAssign}
        className="flex flex-wrap items-end gap-2.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3"
      >
        <label className="min-w-[220px] flex-1 space-y-1 text-xs">
          <span className="block font-semibold text-[#45564D]">Nhân sự</span>
          <Select
            className="h-9 text-xs"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
          >
            <option value="">Chọn nhân sự…</option>
            {eligibleStaff.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} ({u.email})
              </option>
            ))}
          </Select>
        </label>
        <label className="w-48 space-y-1 text-xs">
          <span className="block font-semibold text-[#45564D]">Vai trò</span>
          <Select
            className="h-9 text-xs"
            value={selectedRole}
            onChange={(e) =>
              setSelectedRole(e.target.value as WarehouseAccessRole)
            }
          >
            <option value="OPERATOR">Vận hành</option>
            <option value="MANAGER">Quản lý kho</option>
            <option value="VIEWER">Chỉ xem</option>
          </Select>
        </label>
        <Button
          size="sm"
          type="submit"
          disabled={saving || !selectedUserId}
          className="h-9"
        >
          <UserPlus size={14} aria-hidden="true" />
          Cập nhật quyền
        </Button>
      </form>

      <WarehouseErrorNotice error={assignmentsQuery.error} />

      <div className="overflow-x-auto rounded-xl border border-[#E4DFD5]">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] font-semibold uppercase tracking-wide text-[#576B60]">
            <tr>
              <th className="px-3.5 py-2.5">Nhân sự</th>
              <th className="px-3.5 py-2.5">Email</th>
              <th className="px-3.5 py-2.5">Vai trò</th>
              <th className="px-3.5 py-2.5">Người gán</th>
              <th className="px-3.5 py-2.5">Thời điểm</th>
              <th className="px-3.5 py-2.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE4]">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-6 text-center text-sm text-[#576B60]"
                >
                  Chưa có nhân sự được phân quyền.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={row.userId}
                  className="transition-colors hover:bg-[#FBF9F5]"
                >
                  <td className="px-3.5 py-2.5 font-semibold text-[#16261E]">
                    {row.fullName}
                  </td>
                  <td className="px-3.5 py-2.5 text-xs text-[#576B60]">
                    {row.email}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span
                      title={ROLE_META[row.accessRole]?.desc}
                      className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        ROLE_META[row.accessRole]?.cls ??
                        "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]"
                      }`}
                    >
                      {ROLE_META[row.accessRole]?.label ?? row.accessRole}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-xs text-[#576B60]">
                    {row.assignedBy}
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-xs text-[#576B60]">
                    {formatTime(row.createdAt ?? undefined)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={saving || row.assignedBy === "WAREHOUSE_MANAGER"}
                      className="h-7 px-2 text-xs text-rose-700 hover:bg-rose-50"
                      onClick={() => handleRemove(row.userId, row.fullName)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Gỡ
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 border-t border-[#EFECE4] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#16261E]">
            <ShieldAlert size={15} className="text-[#166534]" aria-hidden="true" />
            Nhật ký bảo mật &amp; truy cập
          </h4>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#576B60]">
              {auditLogs.length} sự kiện
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs"
              disabled={securityAuditQuery.isFetching}
              onClick={() => securityAuditQuery.refetch()}
            >
              <RefreshCw
                size={12}
                aria-hidden="true"
                className={securityAuditQuery.isFetching ? "animate-spin" : ""}
              />
              Làm mới
            </Button>
          </div>
        </div>

        <WarehouseErrorNotice error={securityAuditQuery.error} />

        <div className="max-h-72 overflow-auto rounded-xl border border-[#E4DFD5]">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] font-semibold uppercase tracking-wide text-[#576B60]">
              <tr>
                <th className="px-3 py-2">Thời điểm</th>
                <th className="px-3 py-2">Kết quả</th>
                <th className="px-3 py-2">Hành động</th>
                <th className="px-3 py-2">Tài khoản</th>
                <th className="px-3 py-2">Chi tiết</th>
                <th className="px-3 py-2">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {securityAuditQuery.isPending ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-5 text-center text-xs text-[#576B60]"
                  >
                    Đang tải nhật ký bảo mật…
                  </td>
                </tr>
              ) : auditLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-5 text-center text-xs text-[#576B60]"
                  >
                    Chưa có sự kiện bảo mật nào được ghi nhận.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="transition-colors hover:bg-[#FBF9F5]"
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-[#576B60]">
                      {formatTime(log.createdAt)}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          log.outcome === "DENY"
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : log.outcome === "ALLOW"
                              ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                              : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]"
                        }`}
                      >
                        {log.outcome}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold text-[#16261E]">
                      {ACTION_LABELS[log.action] ?? log.action}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-[#16261E]">
                      {log.actor}
                    </td>
                    <td className="max-w-xs truncate px-3 py-2 text-[#576B60]" title={log.detail ?? log.requestUri ?? undefined}>
                      {log.detail ||
                        (log.httpMethod && log.requestUri
                          ? `${log.httpMethod} ${log.requestUri}`
                          : "—")}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-[#576B60]">
                      {log.clientIp || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
