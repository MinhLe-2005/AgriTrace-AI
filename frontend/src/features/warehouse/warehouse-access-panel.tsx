"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, Trash2, UserPlus } from "lucide-react";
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
    label: "Quản lý kho (MANAGER)",
    desc: "Toàn quyền kho, cấu hình khu/kệ, phân quyền nhân sự & tạo kho mới",
    cls: "border-purple-200 bg-purple-50 text-purple-900",
  },
  OPERATOR: {
    label: "Vận hành (OPERATOR)",
    desc: "Lập/duyệt phiếu nhập-xuất-chuyển-hoàn-hủy, kiểm kê, KCS & xử lý cảnh báo",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-900",
  },
  VIEWER: {
    label: "Chỉ xem (VIEWER)",
    desc: "Xem tồn kho, sơ đồ mặt bằng, biểu đồ IoT và nhật ký (không được sửa)",
    cls: "border-slate-200 bg-slate-100 text-slate-800",
  },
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

  if (!canManageAssignments) {
    return (
      <section className="rounded-2xl border border-[#E4DFD5] bg-white p-5 shadow-2xs">
        <div className="flex items-center gap-2 text-sm font-bold text-[#16261E]">
          <ShieldCheck size={16} className="text-[#166534]" />
          Phân quyền nhân sự theo kho (RBAC)
        </div>
        <p className="mt-1.5 text-xs text-[#576B60]">
          Chỉ quản trị viên hệ thống (ADMIN) hoặc Quản lý kho (MANAGER) của{" "}
          <strong>{warehouseName || "kho này"}</strong> mới có quyền xem và cập nhật danh sách nhân sự được phân công.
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
      toast.success("Đã cập nhật phân quyền nhân sự cho kho.");
      setSelectedUserId("");
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "assignments"],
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
      toast.success(`Đã gỡ quyền của ${fullName} khỏi kho.`);
      await client.invalidateQueries({
        queryKey: ["warehouse", warehouseId, "assignments"],
      });
      await client.invalidateQueries({ queryKey: ["warehouse", "my-access"] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể gỡ phân quyền."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-[#E4DFD5] bg-white p-5 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE4] pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-[#16261E]">
            <ShieldCheck size={18} className="text-[#166534]" />
            Phân quyền nhân sự tại {warehouseName || "kho"}
          </h3>
          <p className="mt-0.5 text-xs text-[#576B60]">
            Nhân sự được gán vào kho này chỉ được phép thao tác trong đúng phạm vi kho được phân công (hệ thống tự chặn chéo kho 403).
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {(Object.keys(ROLE_META) as WarehouseAccessRole[]).map((r) => (
            <span
              key={r}
              className={`rounded-full border px-2.5 py-0.5 font-semibold ${ROLE_META[r].cls}`}
              title={ROLE_META[r].desc}
            >
              {r}
            </span>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleAssign}
        className="flex flex-wrap items-end gap-2.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5"
      >
        <label className="min-w-[220px] flex-1 space-y-1 text-xs">
          <span className="block font-semibold text-[#45564D]">
            Tài khoản nhân sự (WAREHOUSE / ADMIN)
          </span>
          <Select
            className="h-9 text-xs"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
          >
            <option value="">— Chọn nhân sự để phân quyền —</option>
            {eligibleStaff.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} ({u.email})
              </option>
            ))}
          </Select>
        </label>
        <label className="w-56 space-y-1 text-xs">
          <span className="block font-semibold text-[#45564D]">
            Vai trò tại kho này
          </span>
          <Select
            className="h-9 text-xs"
            value={selectedRole}
            onChange={(e) =>
              setSelectedRole(e.target.value as WarehouseAccessRole)
            }
          >
            <option value="OPERATOR">Vận hành (OPERATOR)</option>
            <option value="MANAGER">Quản lý kho (MANAGER)</option>
            <option value="VIEWER">Chỉ xem (VIEWER)</option>
          </Select>
        </label>
        <Button size="sm" type="submit" disabled={saving || !selectedUserId}>
          <UserPlus size={14} />
          Gán / Cập nhật quyền
        </Button>
      </form>

      <WarehouseErrorNotice error={assignmentsQuery.error} />

      <div className="overflow-x-auto rounded-xl border border-[#E4DFD5]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E4DFD5] bg-[#FBF9F5] text-[11px] font-bold uppercase tracking-wide text-[#576B60]">
            <tr>
              <th className="px-3.5 py-2.5">Nhân sự</th>
              <th className="px-3.5 py-2.5">Email</th>
              <th className="px-3.5 py-2.5">Vai trò tại kho</th>
              <th className="px-3.5 py-2.5">Người gán</th>
              <th className="px-3.5 py-2.5">Thời điểm</th>
              <th className="px-3.5 py-2.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE4]">
            {(assignmentsQuery.data ?? []).length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-6 text-center text-[#576B60]"
                >
                  Chưa có nhân sự nào được gán riêng cho kho này.
                </td>
              </tr>
            ) : (
              (assignmentsQuery.data ?? []).map((row) => (
                <tr key={row.userId} className="hover:bg-[#FBF9F5]">
                  <td className="px-3.5 py-2.5 font-semibold text-[#16261E]">
                    {row.fullName}
                  </td>
                  <td className="px-3.5 py-2.5 text-[#576B60]">{row.email}</td>
                  <td className="px-3.5 py-2.5">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        ROLE_META[row.accessRole]?.cls ?? ""
                      }`}
                    >
                      {ROLE_META[row.accessRole]?.label ?? row.accessRole}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-[#576B60]">
                    {row.assignedBy}
                  </td>
                  <td className="px-3.5 py-2.5 text-[#576B60]">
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
                      <Trash2 size={13} />
                      Gỡ
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
