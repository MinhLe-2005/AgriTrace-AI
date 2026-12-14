"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ExternalLink,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { WarehouseAccessPanel } from "@/features/warehouse/warehouse-access-panel";
import {
  REGION_OPTIONS,
  WAREHOUSE_TYPE_OPTIONS,
  regionLabel,
} from "@/features/warehouse/warehouse-network-panel";
import { WarehouseErrorNotice } from "@/features/warehouse/warehouse-utils";
import { getApiErrorMessage } from "@/lib/api";
import { warehouseService } from "@/services/warehouse.service";
import { toast } from "@/stores/toast-store";
import type { Warehouse, WarehouseInput } from "@/types/warehouse";

function str(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

function num(data: FormData, key: string, fallback: number) {
  const parsed = Number(data.get(key));
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function AdminWarehouseGovernancePanel() {
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState("");
  const [editingWarehouse, setEditingWarehouse] = useState<
    Warehouse | "NEW" | null
  >(null);
  const [busy, setBusy] = useState(false);

  const warehousesQuery = useQuery({
    queryKey: ["warehouse", "all"],
    queryFn: warehouseService.all,
    retry: false,
  });

  const managersQuery = useQuery({
    queryKey: ["warehouse", "managers"],
    queryFn: warehouseService.managers,
    retry: false,
  });

  const warehouses = useMemo(
    () => warehousesQuery.data ?? [],
    [warehousesQuery.data]
  );
  const managers = managersQuery.data ?? [];

  useEffect(() => {
    if (!selectedId && warehouses.length > 0) {
      setSelectedId(warehouses[0].id);
    } else if (
      selectedId &&
      warehouses.length > 0 &&
      !warehouses.some((w) => w.id === selectedId)
    ) {
      setSelectedId(warehouses[0].id);
    }
  }, [selectedId, warehouses]);

  const selectedWarehouse =
    warehouses.find((w) => w.id === selectedId) ?? warehouses[0] ?? null;

  async function refreshAll() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["warehouse", "all"] }),
      client.invalidateQueries({ queryKey: ["warehouse", "managers"] }),
      client.invalidateQueries({ queryKey: ["warehouse", "my-access"] }),
      ...(selectedWarehouse
        ? [
            client.invalidateQueries({
              queryKey: ["warehouse", selectedWarehouse.id, "assignments"],
            }),
            client.invalidateQueries({
              queryKey: ["warehouse", selectedWarehouse.id, "security-audit"],
            }),
          ]
        : []),
    ]);
  }

  async function handleSaveWarehouse(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingWarehouse) return;
    const data = new FormData(e.currentTarget);
    const input: WarehouseInput = {
      code: str(data, "code") || null,
      name: str(data, "name"),
      region: str(data, "region") || "MIEN_NAM",
      province: str(data, "province") || null,
      warehouseType: str(data, "warehouseType") || "COLD_HUB",
      location: str(data, "location"),
      contactPhone: str(data, "contactPhone") || null,
      managerId: str(data, "managerId") || null,
      capacityTons: num(data, "capacityTons", 10),
      tempTargetC: num(data, "tempTargetC", 4),
      humidityTarget: num(data, "humidityTarget", 85),
    };
    if (!input.name || !input.location) {
      toast.error("Vui lòng nhập đầy đủ tên kho và địa chỉ.");
      return;
    }
    setBusy(true);
    try {
      const targetId =
        editingWarehouse === "NEW" ? undefined : editingWarehouse.id;
      const saved = await warehouseService.save(input, targetId);
      toast.success(
        targetId ? "Đã cập nhật thông tin kho." : "Đã tạo kho lạnh mới."
      );
      setEditingWarehouse(null);
      if (saved?.id) setSelectedId(saved.id);
      await refreshAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể lưu thông tin kho."));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus(warehouse: Warehouse) {
    setBusy(true);
    try {
      await warehouseService.status(warehouse.id, !warehouse.active);
      toast.success(
        warehouse.active
          ? `Đã tạm ngưng kho ${warehouse.name}.`
          : `Đã kích hoạt lại kho ${warehouse.name}.`
      );
      await refreshAll();
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, "Không thể thay đổi trạng thái hoạt động kho.")
      );
    } finally {
      setBusy(false);
    }
  }

  const activeCount = warehouses.filter((w) => w.active).length;

  return (
    <div className="space-y-5 animate-fade-in">
      <section className="rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#16261E]">
              <Building2 size={16} className="text-[#166534]" aria-hidden="true" />
              Danh mục kho lạnh hệ thống ({warehouses.length} kho · {activeCount}{" "}
              đang hoạt động)
            </h2>
            <p className="mt-0.5 text-xs text-[#576B60]">
              Quản trị viên tạo/sửa/tạm ngưng kho và phân quyền nhân sự phụ trách
              từng kho tại đây. Thủ kho ở cổng Kho chỉ thực hiện nghiệp vụ vận
              hành hằng ngày.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 text-xs"
              disabled={warehousesQuery.isFetching || busy}
              onClick={() => void refreshAll()}
            >
              <RefreshCw
                size={13}
                className={warehousesQuery.isFetching ? "animate-spin" : ""}
              />
              Làm mới
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 bg-[#166534] text-xs text-white hover:bg-[#14532D]"
              disabled={busy}
              onClick={() => setEditingWarehouse("NEW")}
            >
              <Plus size={14} />
              Tạo kho mới
            </Button>
          </div>
        </div>

        <WarehouseErrorNotice error={warehousesQuery.error} />

        {warehousesQuery.isPending ? (
          <p className="py-6 text-center text-xs text-[#576B60]">
            Đang tải danh sách kho lạnh…
          </p>
        ) : warehouses.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#576B60]">
            Chưa có kho nào trong hệ thống. Bấm &ldquo;Tạo kho mới&rdquo; để khởi
            tạo.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {warehouses.map((w) => {
              const isSelected = selectedWarehouse?.id === w.id;
              return (
                <div
                  key={w.id}
                  onClick={() => setSelectedId(w.id)}
                  className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                    isSelected
                      ? "border-[#166534] bg-[#F4FBF6] ring-2 ring-[#166534]/15"
                      : "border-[#E4DFD5] bg-[#FBF9F5]/60 hover:border-[#B8C5BC] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {w.code && (
                          <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#16261E]">
                            {w.code}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            w.active
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {w.active ? "Đang hoạt động" : "Tạm ngưng"}
                        </span>
                      </div>
                      <h3 className="mt-1.5 truncate text-sm font-bold text-[#16261E]">
                        {w.name}
                      </h3>
                      <p className="mt-0.5 truncate text-[11px] text-[#576B60]">
                        {regionLabel(w.region)}
                        {w.province ? ` · ${w.province}` : ""} — {w.location}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#45564D]">
                    <span>
                      Sức chứa:{" "}
                      <strong className="text-[#16261E]">
                        {Number(w.capacityTons).toLocaleString("vi-VN")} tấn
                      </strong>
                    </span>
                    <span>
                      Chuẩn lạnh:{" "}
                      <strong className="text-[#16261E]">
                        {w.tempTargetC}°C · {w.humidityTarget}%
                      </strong>
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#576B60]">
                    Phụ trách chính:{" "}
                    <strong className="text-[#16261E]">
                      {w.managerName || "Chưa gán"}
                    </strong>
                  </p>

                  <div
                    className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E4DFD5]/80 pt-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? "primary" : "secondary"}
                      className={`h-7 px-2.5 text-[11px] ${
                        isSelected
                          ? "bg-[#166534] text-white hover:bg-[#14532D]"
                          : ""
                      }`}
                      onClick={() => setSelectedId(w.id)}
                    >
                      <ShieldCheck size={12} />
                      {isSelected ? "Đang chọn phân quyền" : "Phân quyền & Log"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-[11px]"
                      disabled={busy}
                      onClick={() => setEditingWarehouse(w)}
                    >
                      <Pencil size={12} />
                      Sửa
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className={`h-7 px-2.5 text-[11px] ${
                        w.active
                          ? "text-rose-700 hover:bg-rose-50"
                          : "text-emerald-700 hover:bg-emerald-50"
                      }`}
                      disabled={busy}
                      onClick={() => void handleToggleStatus(w)}
                    >
                      <Power size={12} />
                      {w.active ? "Tạm ngưng" : "Kích hoạt"}
                    </Button>
                    <Link
                      href={`/dashboard/warehouse?warehouse=${encodeURIComponent(w.id)}&tab=overview`}
                      className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#166534] hover:bg-emerald-50"
                    >
                      Vào kho
                      <ExternalLink size={11} />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {selectedWarehouse && (
        <WarehouseAccessPanel
          warehouseId={selectedWarehouse.id}
          warehouseName={selectedWarehouse.name}
          canManageAssignments={true}
          eligibleStaff={managers}
        />
      )}

      {editingWarehouse && (
        <Modal
          title={
            editingWarehouse === "NEW"
              ? "Tạo kho lạnh mới"
              : `Sửa thông tin: ${editingWarehouse.name}`
          }
          onClose={() => {
            if (!busy) setEditingWarehouse(null);
          }}
        >
          <form onSubmit={handleSaveWarehouse} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Mã kho</span>
                <Input
                  name="code"
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? ""
                      : (editingWarehouse.code ?? "")
                  }
                  placeholder="VD: KHO-HCM01"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Tên kho *</span>
                <Input
                  name="name"
                  required
                  defaultValue={
                    editingWarehouse === "NEW" ? "" : editingWarehouse.name
                  }
                  placeholder="VD: Kho Lạnh Trung Tâm TP.HCM"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Khu vực</span>
                <Select
                  name="region"
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? "MIEN_NAM"
                      : (editingWarehouse.region ?? "MIEN_NAM")
                  }
                >
                  {REGION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Tỉnh / Thành phố</span>
                <Input
                  name="province"
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? ""
                      : (editingWarehouse.province ?? "")
                  }
                  placeholder="VD: TP. Hồ Chí Minh"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Loại hình kho</span>
                <Select
                  name="warehouseType"
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? "COLD_HUB"
                      : (editingWarehouse.warehouseType ?? "COLD_HUB")
                  }
                >
                  {WAREHOUSE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Điện thoại liên hệ</span>
                <Input
                  name="contactPhone"
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? ""
                      : (editingWarehouse.contactPhone ?? "")
                  }
                  placeholder="VD: 0901234567"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-[#16261E]">
              <span>Địa chỉ *</span>
              <Input
                name="location"
                required
                defaultValue={
                  editingWarehouse === "NEW" ? "" : editingWarehouse.location
                }
                placeholder="Số nhà, đường, quận/huyện..."
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#16261E]">
              <span>Người phụ trách chính</span>
              <Select
                name="managerId"
                defaultValue={
                  editingWarehouse === "NEW"
                    ? ""
                    : (editingWarehouse.managerId ?? "")
                }
              >
                <option value="">— Chưa gán người phụ trách —</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} ({m.email})
                  </option>
                ))}
              </Select>
            </label>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Sức chứa (tấn)</span>
                <Input
                  name="capacityTons"
                  type="number"
                  min={0.01}
                  step={0.01}
                  required
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? 10
                      : editingWarehouse.capacityTons
                  }
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Nhiệt độ (°C)</span>
                <Input
                  name="tempTargetC"
                  type="number"
                  step={0.1}
                  required
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? 4
                      : editingWarehouse.tempTargetC
                  }
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#16261E]">
                <span>Độ ẩm (%)</span>
                <Input
                  name="humidityTarget"
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  required
                  defaultValue={
                    editingWarehouse === "NEW"
                      ? 85
                      : editingWarehouse.humidityTarget
                  }
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setEditingWarehouse(null)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-[#166534] text-white hover:bg-[#14532D]"
                disabled={busy}
              >
                {busy
                  ? "Đang lưu…"
                  : editingWarehouse === "NEW"
                    ? "Tạo kho"
                    : "Lưu thay đổi"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
