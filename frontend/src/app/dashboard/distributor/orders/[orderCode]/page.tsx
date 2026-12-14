"use client";

import {
  ArrowLeft,
  CheckSquare,
  CreditCard,
  Package,
  Phone,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { DistributorPageHeader, ShipmentStatusBadge } from "@/components/distributor/distributor-ui";
import { DeliveryCustomerChatPanel } from "@/features/distributor/DeliveryCustomerChatPanel";
import { subscribeToDistributorChanges } from "@/features/distributor/realtime";
import type { OrderFulfillment } from "@/features/distributor/types";
import { getApiErrorMessage } from "@/lib/api";
import type { ApiOrder } from "@/services/catalog.service";
import { distributorService } from "@/services/distributor.service";
import { warehouseService } from "@/services/warehouse.service";
import { toast } from "@/stores/toast-store";
import type { WarehouseDestination } from "@/types/warehouse";

function money(value: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value);
}

export default function DistributorOrderDetailPage() {
  const params = useParams<{ orderCode: string }>();
  const orderCode = decodeURIComponent(params.orderCode);
  const [order, setOrder] = useState<ApiOrder | null>(null);
  const [fulfillment, setFulfillment] = useState<OrderFulfillment | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseDestination[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [shipments, setShipments] = useState<
    Awaited<ReturnType<typeof distributorService.getShipments>>
  >([]);

  const [selectedItems, setSelectedItems] = useState<
    Record<
      number,
      {
        selected: boolean;
        sourceWarehouseId: string;
        reservationId: string;
        outboundDocumentLineId: string;
        lotCode: string;
        plannedQuantity: string;
      }
    >
  >({});
  const [driverName, setDriverName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [creatingShipment, setCreatingShipment] = useState(false);

  const loadData = useCallback(() => {
    distributorService
      .getOrder(orderCode)
      .then((data) => {
        setOrder(data);
        setLoadState("ready");
      })
      .catch(() => setLoadState("error"));
    distributorService.getOrderFulfillment(orderCode).then(setFulfillment).catch(() => undefined);
    distributorService.getShipments().then(setShipments).catch(() => undefined);
  }, [orderCode]);

  useEffect(() => {
    loadData();
    warehouseService.destinations().then(setWarehouses).catch(() => undefined);
    return subscribeToDistributorChanges(loadData);
  }, [loadData]);

  const shipment = useMemo(
    () => shipments.find((item) => item.orderCodes.includes(orderCode)),
    [orderCode, shipments]
  );

  const defaultWhId = warehouses[0]?.id ?? "";

  async function createShipmentFromItems(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || !fulfillment) return;
    const chosen = fulfillment.items
      .filter((item) => selectedItems[item.orderItemId]?.selected)
      .map((item) => {
        const cfg = selectedItems[item.orderItemId];
        return {
          orderItemId: item.orderItemId,
          sourceWarehouseId: cfg.sourceWarehouseId || defaultWhId,
          reservationId: cfg.reservationId.trim() || undefined,
          outboundDocumentLineId: cfg.outboundDocumentLineId.trim() || undefined,
          lotCode: cfg.lotCode.trim() || undefined,
          plannedQuantity: Number(cfg.plannedQuantity || item.remainingQuantity || 0),
          unit: "kg",
        };
      });

    if (chosen.length === 0) {
      toast.error("Vui lòng tick chọn ít nhất 1 dòng sản phẩm để tạo chuyến.");
      return;
    }
    if (!driverName.trim() || !vehicleNumber.trim()) {
      toast.error("Vui lòng nhập tên tài xế và biển số xe.");
      return;
    }

    setCreatingShipment(true);
    try {
      const originWh = warehouses.find((w) => w.id === chosen[0].sourceWarehouseId);
      const created = await distributorService.createShipment({
        orderCodes: [order.orderCode],
        driverName: driverName.trim(),
        vehicleNumber: vehicleNumber.trim(),
        origin: originWh?.name || "Kho nguồn",
        destination: `${order.receiverName} · ${order.receiverAddress}`,
        productSummary: chosen.map((c) => `#${c.orderItemId} (${c.plannedQuantity}kg)`).join(", "),
        lotCode: chosen[0].lotCode || order.lotCode || "",
        temperatureC: 4.5,
        items: chosen,
      });
      toast.success(`Đã tạo chuyến ${created.shipmentCode} cho ${chosen.length} dòng sản phẩm.`);
      setSelectedItems({});
      loadData();
    } catch (error) {
      toast.error(`Không thể tạo chuyến: ${getApiErrorMessage(error)}`);
    } finally {
      setCreatingShipment(false);
    }
  }

  if (loadState === "loading") return <p role="status">Đang tải chi tiết đơn hàng…</p>;
  if (!order || order.orderCode !== orderCode) {
    return (
      <div className="space-y-5">
        <Link
          href="/dashboard/distributor/orders"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:underline"
        >
          <ArrowLeft size={15} /> Quay lại danh sách đơn
        </Link>
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          Không tải được chi tiết đơn hàng <strong>{orderCode}</strong>.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/dashboard/distributor/orders"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:underline"
        >
          <ArrowLeft size={15} /> Quay lại danh sách đơn
        </Link>
      </div>
      <DistributorPageHeader
        title={`Đơn hàng ${order.orderCode}`}
        description={`Lô hàng ${order.lotCode || "chưa gán"} • ${order.items.length} sản phẩm · Trạng thái: ${fulfillment?.orderStatus || order.status}`}
        icon={Package}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="shadow-xs overflow-hidden rounded-2xl border border-gray-200 bg-white lg:col-span-2">
          <div className="border-b border-gray-100 p-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-gray-900">
              Tiến độ từng dòng sản phẩm (Fulfillment &amp; Phân bổ chuyến)
            </h2>
            <span className="text-[11px] text-gray-500">
              Tick chọn dòng còn lại để tạo chuyến
            </span>
          </div>

          <form onSubmit={createShipmentFromItems} className="divide-y divide-gray-100">
            {(fulfillment?.items ?? []).map((item) => {
              const cfg = selectedItems[item.orderItemId] ?? {
                selected: false,
                sourceWarehouseId: defaultWhId,
                reservationId: "",
                outboundDocumentLineId: "",
                lotCode: item.shipments[0]?.lotCode || order.lotCode || "",
                plannedQuantity: String(item.remainingQuantity > 0 ? item.remainingQuantity : item.orderedQuantity),
              };
              const lotDisplay =
                item.shipments.map((s) => s.lotCode).filter(Boolean).join(", ") || order.lotCode || "—";

              return (
                <div key={item.orderItemId} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cfg.selected}
                        disabled={item.remainingQuantity <= 0}
                        onChange={(e) =>
                          setSelectedItems((prev) => ({
                            ...prev,
                            [item.orderItemId]: { ...cfg, selected: e.target.checked },
                          }))
                        }
                        className="mt-1 rounded border-gray-300"
                      />
                      <div>
                        <p className="text-sm font-bold text-gray-900">{item.productName}</p>
                        <p className="text-[11px] text-gray-500 mt-0.5">
                          Mã lô: <strong className="font-mono text-gray-800">{lotDisplay}</strong>
                        </p>
                      </div>
                    </label>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      {item.fulfillmentStatus}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 rounded-xl bg-gray-50 p-2.5 text-[11px]">
                    <div>
                      <span className="text-gray-400 block">Đặt</span>
                      <strong className="text-gray-900">{item.orderedQuantity}</strong>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Đã phân bổ</span>
                      <strong className="text-gray-900">{item.allocatedQuantity}</strong>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Đang giao</span>
                      <strong className="text-blue-700">{item.inTransitQuantity}</strong>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Đã nhận</span>
                      <strong className="text-emerald-700">{item.deliveredQuantity}</strong>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Hư hỏng</span>
                      <strong className="text-rose-700">{item.damagedQuantity}</strong>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Còn lại</span>
                      <strong className="text-amber-800">{item.remainingQuantity}</strong>
                    </div>
                  </div>

                  {item.shipments.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {item.shipments.map((s) => (
                        <Link
                          key={s.shipmentItemId}
                          href={`/dashboard/distributor/shipments/${encodeURIComponent(s.shipmentCode)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 font-mono font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <Truck size={12} />
                          {s.shipmentCode} ({s.plannedQuantity} {s.unit} · {s.itemStatus})
                        </Link>
                      ))}
                    </div>
                  )}

                  {cfg.selected && (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-amber-200 bg-amber-50/40 p-3 text-xs">
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-gray-600">Kho xuất *</span>
                        <select
                          value={cfg.sourceWarehouseId || defaultWhId}
                          onChange={(e) =>
                            setSelectedItems((prev) => ({
                              ...prev,
                              [item.orderItemId]: { ...cfg, sourceWarehouseId: e.target.value },
                            }))
                          }
                          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs"
                        >
                          {warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-gray-600">Mã lô (từ kho)</span>
                        <input
                          type="text"
                          value={cfg.lotCode}
                          onChange={(e) =>
                            setSelectedItems((prev) => ({
                              ...prev,
                              [item.orderItemId]: { ...cfg, lotCode: e.target.value },
                            }))
                          }
                          placeholder="LOT-..."
                          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-gray-600">Reservation / Outbound Line ID *</span>
                        <input
                          type="text"
                          value={cfg.outboundDocumentLineId || cfg.reservationId}
                          onChange={(e) =>
                            setSelectedItems((prev) => ({
                              ...prev,
                              [item.orderItemId]: { ...cfg, reservationId: e.target.value },
                            }))
                          }
                          placeholder="UUID reservation kho"
                          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-gray-600">Số lượng phân bổ *</span>
                        <input
                          type="number"
                          step="0.001"
                          min="0.001"
                          max={item.remainingQuantity > 0 ? item.remainingQuantity : undefined}
                          value={cfg.plannedQuantity}
                          onChange={(e) =>
                            setSelectedItems((prev) => ({
                              ...prev,
                              [item.orderItemId]: { ...cfg, plannedQuantity: e.target.value },
                            }))
                          }
                          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs"
                        />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}

            {Object.values(selectedItems).some((v) => v.selected) && (
              <div className="p-4 bg-amber-50/50 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <input
                    type="text"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="Tên tài xế *"
                    className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-xs"
                    required
                  />
                  <input
                    type="text"
                    value={vehicleNumber}
                    onChange={(e) => setVehicleNumber(e.target.value)}
                    placeholder="Biển số xe *"
                    className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-xs"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingShipment}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <CheckSquare size={14} />
                  {creatingShipment ? "Đang tạo chuyến..." : "Tạo Shipment từ nhóm item đã chọn"}
                </button>
              </div>
            )}

            <div className="flex justify-between bg-gray-50 p-4 text-sm font-bold text-gray-900">
              <span>Tổng đơn hàng</span>
              <span>{money(order.total)}</span>
            </div>
          </form>
        </section>

        <div className="space-y-5">
          <section className="shadow-xs rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="text-sm font-bold text-gray-900">Thông tin giao nhận</h2>
            <div className="mt-3 space-y-2 text-xs text-gray-600">
              <p>
                <strong className="text-gray-900">{order.receiverName}</strong>
              </p>
              <p className="flex items-center gap-1.5">
                <Phone size={13} className="text-gray-400" />
                {order.receiverPhone}
              </p>
              <p className="leading-relaxed">{order.receiverAddress}</p>
              <p className="border-t border-gray-100 pt-2">
                <span className="text-gray-400">Khung giao:</span>{" "}
                <strong className="text-gray-800">{order.deliverySlot || "Linh hoạt"}</strong>
              </p>
              {order.deliveryNote && (
                <p className="rounded-lg border border-amber-100 bg-amber-50 p-2.5 text-amber-900">
                  Ghi chú: {order.deliveryNote}
                </p>
              )}
            </div>
          </section>

          <section className="shadow-xs rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
              <Truck size={16} className="text-amber-700" /> Chuyến vận chuyển
            </h2>
            {shipment ? (
              <div className="mt-3 space-y-2 text-xs text-gray-600">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono font-bold text-amber-900">{shipment.shipmentCode}</p>
                  <ShipmentStatusBadge status={shipment.status} />
                </div>
                <p>
                  {shipment.driverName} · {shipment.vehicleNumber}
                </p>
                <Link
                  href={`/dashboard/distributor/shipments/${encodeURIComponent(shipment.shipmentCode)}`}
                  className="inline-flex items-center gap-1 font-bold text-amber-700 hover:underline"
                >
                  Mở hành trình →
                </Link>
              </div>
            ) : (
              <Link
                href={`/dashboard/distributor/shipments?order=${encodeURIComponent(order.orderCode)}`}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 hover:underline"
              >
                Tạo chuyến vận chuyển cho đơn này →
              </Link>
            )}
          </section>

          <section className="shadow-xs rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
              <CreditCard size={16} className="text-amber-700" /> Thanh toán
            </h2>
            <p className="mt-3 text-xs text-gray-600">
              Phương thức: <strong className="text-gray-900">{order.paymentMethod}</strong>
            </p>
          </section>
        </div>
      </div>

      <DeliveryCustomerChatPanel
        orderCode={order.orderCode}
        receiverName={order.receiverName}
        driverName={shipment?.driverName || order.driverName}
      />
    </div>
  );
}
