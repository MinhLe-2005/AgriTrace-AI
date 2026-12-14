"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, PackageCheck, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { getApiErrorMessage } from "@/lib/api";
import { warehouseService } from "@/services/warehouse.service";
import { ORDER_STATUS_LABELS } from "./warehouse-utils";
import type { Allocation, EligibleWarehouseOrder, PendingWarehouseOrder } from "@/types/warehouse";

interface ReservationProps {
  warehouseId: string;
  pendingOrders: PendingWarehouseOrder[];
  initialOrderCode?: string;
  busy: boolean;
  close: () => void;
  onQuickInbound?: (productName?: string) => void;
  prepareAll?: (orderId: number, orderCode: string) => Promise<boolean>;
  reserve: (
    orderId: number,
    product: string,
    kg: number,
    ttl: number
  ) => Promise<boolean>;
}

export function WarehouseOrderReservation({
  warehouseId,
  pendingOrders,
  initialOrderCode = "",
  busy,
  close,
  onQuickInbound,
  prepareAll,
  reserve,
}: ReservationProps) {
  const [reference, setReference] = useState(initialOrderCode);
  const [searched, setSearched] = useState(initialOrderCode.trim());
  const [filter, setFilter] = useState("");
  const [manualLookup, setManualLookup] = useState(false);
  const order = useQuery({
    queryKey: ["warehouse", warehouseId, "eligible-order", searched],
    queryFn: () => warehouseService.lookupOrder(warehouseId, searched),
    enabled: !!searched,
    retry: false,
  });
  const expiredPaid = useQuery({
    queryKey: ["warehouse", warehouseId, "expired-paid-orders"],
    queryFn: () => warehouseService.expiredPaidOrders(warehouseId),
    retry: false,
  });
  const matched = searched === reference.trim() && !!searched;
  const filteredOrders = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase("vi-VN");
    if (!needle) return pendingOrders;
    return pendingOrders.filter((order) =>
      [order.orderCode, order.lotCode, order.receiverName, order.receiverPhone, order.receiverAddress, order.productSummary]
        .some((value) => value?.toLocaleLowerCase("vi-VN").includes(needle))
    );
  }, [filter, pendingOrders]);

  function search(event: FormEvent) {
    event.preventDefault();
    const value = reference.trim();
    if (!value) return;
    if (value === searched) void order.refetch();
    else setSearched(value);
  }

  return (
    <Modal
      title="Chuẩn bị hàng cho đơn"
      onClose={() => {
        if (!busy) close();
      }}
    >
      {(expiredPaid.data ?? []).length > 0 && (
        <div className="mb-3 space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
          <p className="text-xs font-semibold text-amber-900">
            Đơn đã thanh toán cần giữ lại
          </p>
          <div className="flex flex-wrap gap-1.5">
            {expiredPaid.data?.map((entry) => (
              <Button
                key={entry.id}
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 px-2.5 font-mono text-xs"
                disabled={busy}
                onClick={() => {
                  setReference(entry.orderCode);
                  setSearched(entry.orderCode);
                }}
              >
                {entry.orderCode}
              </Button>
            ))}
          </div>
        </div>
      )}
      {expiredPaid.isError && (
        <p role="alert" className="mb-3 text-xs text-rose-700">
          Không tải được danh sách đơn cần giữ lại.
        </p>
      )}
      <div className="space-y-2 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-[#16261E]">Chọn đơn cần chuẩn bị</span>
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#576B60]"
              aria-hidden="true"
            />
            <Input
              autoFocus
              className="h-9 pl-8 text-sm"
              placeholder="Tìm mã đơn, mã lô, người nhận hoặc sản phẩm…"
              value={filter}
              disabled={busy}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
        </label>
        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
          {filteredOrders.length ? filteredOrders.map((order) => {
            const stockLabel = order.hasReservationInThisWarehouse
              ? "Đã giữ hàng tại kho này"
              : order.stockAvailabilityHere === "FULL"
                ? "Có hàng cùng mặt hàng tại kho"
                : order.stockAvailabilityHere === "PARTIAL"
                  ? "Một phần mặt hàng có tại kho"
                  : "Chưa thấy mặt hàng tại kho";
            const selected = searched === order.orderCode;
            return (
              <button
                key={order.orderCode}
                type="button"
                disabled={busy}
                onClick={() => {
                  setReference(order.orderCode);
                  setSearched(order.orderCode);
                  setManualLookup(false);
                }}
                className={`w-full rounded-xl border p-2.5 text-left transition ${selected
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-[#EFECE4] bg-[#FBF9F5] hover:border-emerald-200 hover:bg-emerald-50/50"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-[#16261E]">{order.orderCode}</span>
                    <span className="rounded-full bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#576B60] ring-1 ring-[#E4DFD5]">
                      {order.itemCount} món
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      order.stockAvailabilityHere === "FULL"
                        ? "bg-emerald-100 text-[#166534]"
                        : order.stockAvailabilityHere === "PARTIAL"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-[#EFECE4] text-[#576B60]"
                    }`}
                  >
                    {stockLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-[#33483B]">{order.receiverName}</p>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-[#576B60]">{order.productSummary || "Chưa có thông tin sản phẩm"}</p>
              </button>
            );
          }) : (
            <p className="rounded-xl bg-[#FBF9F5] p-3 text-xs text-[#576B60]">
              {pendingOrders.length ? "Không tìm thấy đơn khớp với nội dung tìm kiếm." : "Không có đơn đang chờ xử lý tại kho này."}
            </p>
          )}
        </div>
        <button
          type="button"
          className="text-[11px] font-semibold text-[#166534] hover:underline"
          onClick={() => setManualLookup((value) => !value)}
        >
          {manualLookup ? "Ẩn tra cứu mã đơn" : "Không thấy đơn? Tra cứu bằng mã đơn"}
        </button>
        {manualLookup && (
          <form className="flex items-end gap-2" onSubmit={search}>
            <label className="block flex-1 space-y-1 text-xs">
              <span className="font-semibold text-[#16261E]">Mã đơn</span>
              <Input
                required
                maxLength={64}
                className="h-9 font-mono text-sm"
                placeholder="Nhập mã đơn…"
                value={reference}
                disabled={busy}
                onChange={(event) => setReference(event.target.value)}
              />
            </label>
            <Button type="submit" variant="secondary" className="h-9 px-3.5 text-xs" disabled={busy || !reference.trim()}>
              Tra đơn
            </Button>
          </form>
        )}
      </div>
      {matched && order.isFetching && (
        <p role="status" className="mt-3 text-xs text-[#576B60]">
          Đang tra đơn…
        </p>
      )}
      {matched && order.error && (
        <p
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
        >
          <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
          <span>{getApiErrorMessage(order.error)}</span>
        </p>
      )}
      {matched && order.data && !order.isFetching && !order.error && (
        <OrderLines
          key={order.data.id}
          warehouseId={warehouseId}
          order={order.data}
          busy={busy}
          reserve={reserve}
          prepareAll={prepareAll}
          onQuickInbound={onQuickInbound}
          onSuccess={close}
          onFailure={() => {
            void order.refetch();
          }}
        />
      )}
    </Modal>
  );
}

function OrderLines({
  warehouseId,
  order,
  busy,
  reserve,
  prepareAll,
  onQuickInbound,
  onSuccess,
  onFailure,
}: {
  warehouseId: string;
  order: EligibleWarehouseOrder;
  busy: boolean;
  reserve: ReservationProps["reserve"];
  prepareAll?: ReservationProps["prepareAll"];
  onQuickInbound?: (productName?: string) => void;
  onSuccess: () => void;
  onFailure: () => void;
}) {
  const [product, setProduct] = useState("");
  const lines = order.lines.filter((line) => (line.remainingKg ?? 0) >= 0.001);
  const selected = lines.find((line) => line.productId === product) ?? lines[0];
  const remaining = selected?.remainingKg ?? 0;
  const maxKg = Math.floor((remaining + 1e-9) * 1000) / 1000;
  const [kgInput, setKgInput] = useState<string>(() =>
    maxKg > 0 ? String(maxKg) : ""
  );
  const [previewRequest, setPreviewRequest] = useState<{
    productId: string;
    quantityKg: number;
  } | null>(null);
  const requestedKg = Number(kgInput);
  const canPreview = !!selected && Number.isFinite(requestedKg)
    && requestedKg > 0 && requestedKg <= maxKg;
  const currentPreview = previewRequest?.productId === selected?.productId
    && previewRequest?.quantityKg === requestedKg;
  const fefoPreview = useQuery<Allocation[]>({
    queryKey: ["warehouse", warehouseId, "fefo-preview", previewRequest?.productId, previewRequest?.quantityKg],
    queryFn: () => previewRequest
      ? warehouseService.fefo(warehouseId, previewRequest.productId, previewRequest.quantityKg)
      : Promise.resolve([]),
    enabled: previewRequest != null,
    retry: false,
  });

  function handleSelectProduct(nextProduct: string) {
    setProduct(nextProduct);
    const nextLine = lines.find((l) => l.productId === nextProduct);
    const nextMax =
      Math.floor(((nextLine?.remainingKg ?? 0) + 1e-9) * 1000) / 1000;
    setKgInput(nextMax > 0 ? String(nextMax) : "");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    const data = new FormData(event.currentTarget);
    if (
      await reserve(
        order.id,
        selected.productId,
        Number(data.get("kg")),
        Number(data.get("ttl"))
      )
    )
      onSuccess();
    else onFailure();
  }

  return (
    <form
      className="mt-3.5 space-y-3.5 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs"
      onSubmit={submit}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-2.5 text-sm">
        <span className="font-mono font-bold text-[#16261E]">
          #{order.orderCode}
        </span>
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#166534]">
          {ORDER_STATUS_LABELS[order.status] ?? order.status}
        </span>
      </div>

      {order.lines.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#E4DFD5]">
          <table className="w-full text-left text-[11px]">
            <thead className="border-b border-[#EFECE4] bg-[#FBF9F5] text-[10px] font-bold uppercase text-[#576B60]">
              <tr>
                <th className="px-2.5 py-2">Sản phẩm trong đơn</th>
                <th className="px-2.5 py-2 text-right">Đặt (kg)</th>
                <th className="px-2.5 py-2 text-right">Đã giữ/xuất</th>
                <th className="px-2.5 py-2 text-right">Còn thiếu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {order.lines.map((line) => {
                const dem = line.demandKg ?? 0;
                const rem = Math.max(0, line.remainingKg ?? 0);
                const done = Math.max(0, Math.round((dem - rem) * 1000) / 1000);
                const isSelectable = rem >= 0.001;
                const isSelected = selected?.productId === line.productId;
                return (
                  <tr
                    key={line.productId}
                    onClick={() => {
                      if (isSelectable) handleSelectProduct(line.productId);
                    }}
                    className={`${
                      isSelectable ? "cursor-pointer hover:bg-emerald-50/50" : "bg-[#FBF9F5]/60"
                    } ${isSelected ? "bg-emerald-50/80" : ""}`}
                  >
                    <td className="px-2.5 py-2 font-medium text-[#16261E]">
                      {line.productName || line.productId}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#576B60]">
                      {line.demandKg != null ? line.demandKg.toLocaleString("vi-VN") : "—"}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#166534]">
                      {line.demandKg != null ? done.toLocaleString("vi-VN") : "—"}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums">
                      {line.issue ? (
                        <span className="text-amber-700">Chưa quy đổi</span>
                      ) : rem >= 0.001 ? (
                        <span className="text-amber-700">{rem.toLocaleString("vi-VN")} kg</span>
                      ) : (
                        <span className="text-[#166534]">Đủ</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {order.lines
        .filter((line) => line.issue)
        .map((line) => (
          <p
            key={line.productId}
            className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800"
          >
            <strong>{line.productName || line.productId}</strong> · Chưa quy đổi sang kg — khai báo quy đổi ở tab Sơ đồ &amp; Vị trí.
          </p>
        ))}

      {selected ? (
        <>
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#16261E]">Sản phẩm đang chuẩn bị</span>
            <Select
              value={selected.productId}
              onChange={(event) => handleSelectProduct(event.target.value)}
              disabled={busy}
            >
              {lines.map((line) => (
                <option key={line.productId} value={line.productId}>
                  {line.productName || line.productId} — còn thiếu {(line.remainingKg ?? 0).toLocaleString("vi-VN")} / {(line.demandKg ?? 0).toLocaleString("vi-VN")} kg
                </option>
              ))}
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3 text-xs">
            <div>
              <span className="block text-[#576B60]">Đơn yêu cầu</span>
              <strong className="text-sm tabular-nums text-[#16261E]">
                {selected.demandKg?.toLocaleString("vi-VN")} kg
              </strong>
            </div>
            <div>
              <span className="block text-[#576B60]">Còn cần giữ</span>
              <strong className="text-sm tabular-nums text-[#166534]">
                {remaining.toLocaleString("vi-VN")} kg
              </strong>
            </div>
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <label htmlFor="reserve-kg" className="font-semibold text-[#16261E]">
                Khối lượng chuẩn bị (kg)
              </label>
              <div className="flex gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setKgInput(
                      String(Math.max(0.001, Math.round((maxKg / 2) * 1000) / 1000))
                    )
                  }
                  className="font-medium text-[#576B60] hover:text-[#166534]"
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => setKgInput(String(maxKg))}
                  className="font-semibold text-[#166534] hover:underline"
                >
                  Đủ đơn ({maxKg.toLocaleString("vi-VN")} kg)
                </button>
              </div>
            </div>
            <Input
              id="reserve-kg"
              name="kg"
              type="number"
              step="0.001"
              min="0.001"
              max={maxKg}
              value={kgInput}
              onChange={(e) => setKgInput(e.target.value)}
              required
              disabled={busy}
            />
            <input type="hidden" name="ttl" value={120} />
            <p className="text-[11px] text-[#576B60]">
              Kho tự động chọn lô gần hạn dùng nhất và chuyển đơn sang trạng thái{" "}
              <strong className="text-[#166534]">Đang chuẩn bị hàng</strong>.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="mt-2 h-8 text-xs"
              disabled={busy || !canPreview}
              onClick={() => selected && setPreviewRequest({
                productId: selected.productId,
                quantityKg: requestedKg,
              })}
            >
              Xem lô theo FEFO
            </Button>
          </div>

          {currentPreview && fefoPreview.isFetching && (
            <p role="status" className="rounded-lg bg-[#FBF9F5] p-2.5 text-xs text-[#576B60]">
              Đang tìm lô còn hàng theo hạn dùng…
            </p>
          )}
          {currentPreview && fefoPreview.error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
              <span>{getApiErrorMessage(fefoPreview.error)}</span>
              {onQuickInbound && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 gap-1 border-rose-200 bg-white px-2.5 text-[11px] text-rose-800 hover:bg-rose-100"
                  onClick={() => onQuickInbound(selected.productName || selected.productId)}
                >
                  <Plus size={12} />
                  Nhập thêm hàng vào kho
                </Button>
              )}
            </div>
          )}
          {currentPreview && fefoPreview.data && !fefoPreview.isFetching && !fefoPreview.error && (
            <div className="overflow-hidden rounded-xl border border-[#D8E6D9]">
              <div className="bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                Lô đề xuất · hạn dùng gần nhất trước
              </div>
              {fefoPreview.data.length ? (
                <div className="divide-y divide-[#EFECE4]">
                  {[...fefoPreview.data]
                    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
                    .map((allocation) => (
                      <div key={allocation.balanceId} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <div>
                          <p className="font-mono font-semibold text-[#16261E]">{allocation.lotCode}</p>
                          <p className="text-[11px] text-[#576B60]">HSD {allocation.expiryDate}</p>
                        </div>
                        <span className="shrink-0 font-mono font-semibold tabular-nums text-[#166534]">
                          {allocation.quantityKg.toLocaleString("vi-VN")} kg
                        </span>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-amber-800">
                  <span>Kho chưa có lô khả dụng cho số lượng này.</span>
                  {onQuickInbound && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 gap-1 px-2.5 text-[11px]"
                      onClick={() => onQuickInbound(selected.productName || selected.productId)}
                    >
                      <Plus size={12} />
                      Nhập thêm hàng vào kho
                    </Button>
                  )}
                </div>
              )}
              <p className="border-t border-[#EFECE4] px-3 py-2 text-[10px] text-[#576B60]">
                Khi xác nhận, hệ thống kiểm tra tồn và áp dụng FEFO lại.
              </p>
            </div>
          )}
          {previewRequest && !currentPreview && (
            <p className="text-[11px] text-[#8A5A16]">
              Sản phẩm hoặc số lượng đã đổi; bấm “Xem lô theo FEFO” để cập nhật gợi ý.
            </p>
          )}

          <div className="flex flex-col gap-2">
            {prepareAll && lines.length > 1 && (
              <Button
                type="button"
                disabled={busy}
                className="w-full bg-[#166534] text-white hover:bg-[#14532D]"
                onClick={async () => {
                  if (await prepareAll(order.id, order.orderCode)) onSuccess();
                  else onFailure();
                }}
              >
                <PackageCheck size={15} aria-hidden="true" />
                Chuẩn bị đủ toàn bộ đơn ({lines.length} món)
              </Button>
            )}
            <Button
              type="submit"
              loading={busy}
              variant={prepareAll && lines.length > 1 ? "secondary" : "primary"}
              className={
                prepareAll && lines.length > 1
                  ? "w-full"
                  : "w-full bg-[#166534] text-white hover:bg-[#14532D]"
              }
            >
              <PackageCheck size={15} aria-hidden="true" />
              {lines.length > 1
                ? `Chỉ chuẩn bị riêng "${selected.productName || selected.productId}"`
                : "Bắt đầu chuẩn bị hàng"}
            </Button>
          </div>
        </>
      ) : (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3 text-xs text-[#576B60]"
        >
          <CheckCircle2 size={15} className="shrink-0 text-[#166534]" />
          Đơn không còn dòng hàng cần giữ thêm.
        </p>
      )}
    </form>
  );
}
