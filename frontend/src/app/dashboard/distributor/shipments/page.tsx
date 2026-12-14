"use client";

import {
  CalendarClock,
  Lock,
  MapPin,
  Plus,
  Search,
  Thermometer,
  Truck,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  DistributorPageHeader,
  ShipmentStatusBadge,
  shipmentDate,
  shipmentTemperature,
} from "@/components/distributor/distributor-ui";
import { Modal } from "@/components/ui/modal";
import { subscribeToDistributorChanges } from "@/features/distributor/realtime";
import type {
  CreateShipmentInput,
  DistributorShipment,
  ShipmentStatus,
} from "@/features/distributor/types";
import { shipmentStatusLabel, warehousePreparationLabel } from "@/features/distributor/types";
import { getApiErrorMessage } from "@/lib/api";
import type { ApiOrder } from "@/services/catalog.service";
import { distributorService } from "@/services/distributor.service";
import { farmerService, type ApiHarvestLot } from "@/services/farmer.service";
import { toast } from "@/stores/toast-store";
import { warehouseService } from "@/services/warehouse.service";
import type { Warehouse } from "@/types/warehouse";

const initialShipmentForm: CreateShipmentInput = {
  shipmentCode: "",
  orderCodes: [],
  driverName: "",
  driverPhone: "",
  vehicleNumber: "",
  origin: "",
  destination: "",
  productSummary: "",
  lotCode: "",
  temperatureC: 4.5,
  dispatchTime: "",
  estimatedArrival: "",
};

function currentLocalDateTimeInput(offsetMinutes = 0): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseHarvestDateStartMs(raw?: string | null): number | null {
  const value = (raw || "").trim();
  if (!value) return null;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 0, 0, 0, 0).getTime();
  }
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (ymd) {
    return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 0, 0, 0, 0).getTime();
  }
  return null;
}

function makeShipmentCode() {
  return `SHIP-${String(Date.now()).slice(-6)}`;
}

function shipmentFormFromOrder(
  order: ApiOrder,
  prepWarehouse?: { id: string; name: string; location?: string | null }
): CreateShipmentInput {
  return {
    ...initialShipmentForm,
    orderCodes: [order.orderCode],
    originWarehouseId: prepWarehouse?.id || undefined,
    origin: prepWarehouse
      ? prepWarehouse.location
        ? `${prepWarehouse.name} — ${prepWarehouse.location}`
        : prepWarehouse.name
      : order.items[0]?.origin || "Kho phân phối",
    destination: [
      order.receiverName,
      order.receiverPhone,
      order.receiverAddress,
    ]
      .filter(Boolean)
      .join(" · "),
    productSummary: order.items
      .map((item) => `${item.qty} ${item.name}`)
      .join("; "),
    lotCode: order.lotCode || "",
    dispatchTime: currentLocalDateTimeInput(),
  };
}

export default function DistributorShipmentsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedOrderCode = searchParams.get("order");
  const [shipments, setShipments] = useState<DistributorShipment[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | ShipmentStatus>("ALL");
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState<CreateShipmentInput>(initialShipmentForm);
  const [orderCodesInput, setOrderCodesInput] = useState("");
  const [prefilledOrder, setPrefilledOrder] = useState<ApiOrder | null>(null);
  const [approvedLots, setApprovedLots] = useState<ApiHarvestLot[]>([]);
  const [destinations, setDestinations] = useState<
    Pick<Warehouse, "id" | "code" | "name" | "region" | "location">[]
  >([]);
  const [isLoadingWarehouses, setIsLoadingWarehouses] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const createInFlightRef = useRef(false);
  const selectedHarvestLot =
    prefilledOrder || form.originWarehouseId
      ? undefined
      : approvedLots.find(
          (lot) => lot.code.toLowerCase() === form.lotCode.trim().toLowerCase()
        );
  const lockedOriginWarehouse = useMemo(
    () =>
      prefilledOrder && form.originWarehouseId
        ? destinations.find((item) => item.id === form.originWarehouseId)
        : undefined,
    [destinations, form.originWarehouseId, prefilledOrder]
  );

  const refreshWarehouseDirectory = useCallback(async () => {
    setIsLoadingWarehouses(true);
    try {
      // This endpoint is backed by the same WarehouseService catalogue used by
      // warehouse operators and returns only active, usable warehouses.
      setDestinations(await warehouseService.destinations());
    } catch {
      toast.error("Không tải được danh mục kho đang hoạt động.");
    } finally {
      setIsLoadingWarehouses(false);
    }
  }, []);

  useEffect(() => {
    const refresh = () => {
      distributorService
        .getShipments()
        .then(setShipments)
        .catch(() => undefined);
      farmerService
        .getBatches()
        .then((lots) => {
          if (lots) {
            setApprovedLots(lots.filter((l) => l.status === "Đã duyệt xuất kho"));
          }
        })
        .catch(() => undefined);
    };
    void refresh();
    void refreshWarehouseDirectory();
    return subscribeToDistributorChanges(refresh);
  }, [refreshWarehouseDirectory]);

  useEffect(() => {
    if (!requestedOrderCode) return;

    Promise.all([
      distributorService.getOrder(requestedOrderCode),
      distributorService.getOrders().catch(() => null),
    ])
      .then(([order, summary]) => {
        const prep = summary?.warehousePreparation?.[order.orderCode];
        const prepWarehouse = prep?.warehouses?.[0];
        setPrefilledOrder(order);
        const nextForm = shipmentFormFromOrder(order, prepWarehouse);
        setForm(nextForm);
        setOrderCodesInput(nextForm.orderCodes.join(", "));
        setIsCreating(true);
      })
      .catch(() => undefined);
  }, [requestedOrderCode]);

  const visibleShipments = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return shipments.filter((shipment) => {
      const matchesStatus = status === "ALL" || shipment.status === status;
      const matchesQuery =
        !needle ||
        shipment.shipmentCode.toLowerCase().includes(needle) ||
        shipment.driverName.toLowerCase().includes(needle) ||
        shipment.destination.toLowerCase().includes(needle) ||
        shipment.lotCode?.toLowerCase().includes(needle);
      return matchesStatus && matchesQuery;
    });
  }, [query, shipments, status]);

  function updateForm<Key extends keyof CreateShipmentInput>(
    key: Key,
    value: CreateShipmentInput[Key]
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const conflictingShipments = useMemo(() => {
    const requested = form.orderCodes
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    if (!requested.length) return [];
    const matches: { orderCode: string; shipmentCode: string; status: string }[] = [];
    for (const s of shipments) {
      if ((s.status || "").toUpperCase() === "CANCELLED") continue;
      for (const code of s.orderCodes || []) {
        const up = code.trim().toUpperCase();
        if (requested.includes(up)) {
          matches.push({
            orderCode: code,
            shipmentCode: s.shipmentCode,
            status: s.status,
          });
        }
      }
    }
    return matches;
  }, [form.orderCodes, shipments]);

  async function createShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createInFlightRef.current) return;
    if (
      form.originWarehouseId &&
      form.destinationWarehouseId &&
      form.originWarehouseId === form.destinationWarehouseId
    ) {
      toast.error("Kho xuất phát và kho đích không được trùng nhau.");
      return;
    }
    if (selectedHarvestLot && (!form.destinationWarehouseId || !form.plannedQuantityKg)) {
      toast.error("Chọn kho đích và nhập số kg được chở trên chuyến này.");
      return;
    }
    if (
      !form.driverName.trim() ||
      !form.vehicleNumber.trim() ||
      !form.origin.trim() ||
      !form.destination.trim() ||
      !form.productSummary.trim()
    ) {
      toast.error(
        "Vui lòng nhập đủ tài xế, xe, điểm đi, điểm đến và hàng hóa."
      );
      return;
    }

    if (form.plannedQuantityKg && (!form.destinationWarehouseId || !form.lotCode.trim())) {
      toast.error("Chọn kho đích và lô thu hoạch để nhập khối lượng chuyến.");
      return;
    }
    if (form.dispatchTime && selectedHarvestLot?.harvestDate) {
      const dispatchMs = new Date(form.dispatchTime).getTime();
      const harvestStartMs = parseHarvestDateStartMs(selectedHarvestLot.harvestDate);
      if (
        Number.isFinite(dispatchMs) &&
        harvestStartMs !== null &&
        dispatchMs < harvestStartMs
      ) {
        toast.error(
          `Giờ xuất phát không thể trước ngày thu hoạch lô ${selectedHarvestLot.code} (${selectedHarvestLot.harvestDate}).`
        );
        return;
      }
    }

    const requestedShipmentCode = (form.shipmentCode || "").trim().toUpperCase();
    const existingShipment = requestedShipmentCode
      ? shipments.find(
          (shipment) =>
            shipment.shipmentCode.toUpperCase() === requestedShipmentCode
        )
      : undefined;
    if (existingShipment) {
      toast.info(
        `Mã ${existingShipment.shipmentCode} đã tồn tại. Đang mở chuyến đã tạo.`
      );
      router.push(
        `/dashboard/distributor/shipments/${encodeURIComponent(existingShipment.shipmentCode)}`
      );
      return;
    }

    createInFlightRef.current = true;
    setIsSubmitting(true);
    const shipmentCode = requestedShipmentCode || makeShipmentCode();
    const input: CreateShipmentInput = {
      ...form,
      shipmentCode,
      orderCodes: form.orderCodes.filter(Boolean),
      temperatureC: Number(form.temperatureC) || 4.5,
    };
    try {
      const saved = await distributorService.createShipment(input);
      setShipments((current) => [
        saved,
        ...current.filter((item) => item.shipmentCode !== saved.shipmentCode),
      ]);
      toast.success(`Đã tạo chuyến ${saved.shipmentCode}.`);
    } catch (error) {
      const message = getApiErrorMessage(error);
      toast.error(`Không thể tạo chuyến: ${message}`);
      return;
    } finally {
      createInFlightRef.current = false;
      setIsSubmitting(false);
    }
    setIsCreating(false);
    setForm(initialShipmentForm);
    setOrderCodesInput("");
    setPrefilledOrder(null);
  }

  return (
    <div className="space-y-6">
      <DistributorPageHeader
        title="Quản Lý Vận Chuyển"
        description="Tạo chuyến xe lạnh, theo dõi các lô đang vận chuyển và mở hành trình chi tiết."
        icon={Truck}
        actions={
          <button
            onClick={() => {
              setPrefilledOrder(null);
              setForm({
                ...initialShipmentForm,
                dispatchTime: currentLocalDateTimeInput(),
              });
              setOrderCodesInput("");
              void refreshWarehouseDirectory();
              setIsCreating(true);
            }}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-amber-950 shadow-sm transition-all hover:bg-amber-400"
          >
            <Plus size={15} /> Tạo chuyến vận chuyển
          </button>
        }
      />

      <div className="shadow-xs overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-gray-100 p-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-sm font-bold text-gray-900">
              Danh sách chuyến vận chuyển
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              Nhiệt độ hiển thị là giá trị mới nhất được ghi nhận trên hành
              trình.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Mã chuyến, tài xế, điểm đến"
                className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-xs outline-none focus:border-amber-500 focus:bg-white focus:ring-4 focus:ring-amber-500/10 sm:w-56"
              />
            </label>
            <select
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as "ALL" | ShipmentStatus)
              }
              className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 outline-none focus:border-amber-500"
            >
              <option value="ALL">Tất cả trạng thái</option>
              {(Object.keys(shipmentStatusLabel) as ShipmentStatus[]).map(
                (item) => (
                  <option key={item} value={item}>
                    {shipmentStatusLabel[item]}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        <div className="divide-y divide-gray-100">
          {visibleShipments.map((shipment) => (
            <div
              key={shipment.shipmentCode}
              className="flex flex-col justify-between gap-4 p-4 hover:bg-gray-50/70 sm:p-5 xl:flex-row xl:items-center"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm font-bold text-amber-900">
                    {shipment.shipmentCode}
                  </span>
                  <ShipmentStatusBadge status={shipment.status} />
                  <span className="text-[11px] text-gray-500">
                    {shipment.vehicleNumber} · {shipment.driverName}
                  </span>
                </div>
                <p className="text-xs font-semibold text-gray-800">
                  {shipment.productSummary}
                </p>
                {shipment.orderCodes.map((code) => (
                  <p key={code} className="text-[11px] font-medium text-emerald-800">
                    {code} · {warehousePreparationLabel(shipment.warehousePreparation?.[code])}
                  </p>
                ))}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
                  <span className="flex items-center gap-1">
                    <MapPin size={13} className="text-amber-600" />
                    {shipment.origin} → {shipment.destination}
                    {shipment.plannedQuantityKg != null && (
                      <span className="ml-2 font-medium">
                        Đã nhận {(shipment.receivedQuantityKg ?? 0).toLocaleString("vi-VN")}/
                        {shipment.plannedQuantityKg.toLocaleString("vi-VN")} kg
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-1 font-semibold text-blue-700">
                    <Thermometer size={13} />
                    {shipmentTemperature(shipment)}
                  </span>
                  <span className="flex items-center gap-1">
                    <CalendarClock size={13} />
                    {shipment.status === "IN_TRANSIT"
                      ? `ETA ${shipmentDate(shipment.estimatedArrival)}`
                      : shipmentDate(
                          shipment.actualArrival ?? shipment.dispatchTime
                        )}
                  </span>
                </div>
              </div>
              <Link
                href={`/dashboard/distributor/shipments/${encodeURIComponent(shipment.shipmentCode)}`}
                className="shadow-xs shrink-0 rounded-xl bg-amber-600 px-3.5 py-2 text-center text-xs font-bold text-white hover:bg-amber-700"
              >
                Xem hành trình
              </Link>
            </div>
          ))}
        </div>
        {visibleShipments.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-500">
            Không có chuyến vận chuyển phù hợp.
          </p>
        )}
      </div>

      {isCreating && (
        <Modal
          title="Tạo chuyến vận chuyển mới"
          onClose={() => !isSubmitting && setIsCreating(false)}
        >
          <form
            onSubmit={createShipment}
            className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
          >
            {conflictingShipments.length > 0 && (
              <section className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <p className="font-bold">
                  Đơn hàng đã có chuyến vận chuyển đang hoạt động!
                </p>
                <ul className="space-y-1">
                  {conflictingShipments.map((c) => (
                    <li
                      key={`${c.orderCode}-${c.shipmentCode}`}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>
                        Đơn <strong className="font-mono">{c.orderCode}</strong> đang thuộc chuyến{" "}
                        <strong className="font-mono">{c.shipmentCode}</strong>
                      </span>
                      <Link
                        href={`/dashboard/distributor/shipments/${encodeURIComponent(c.shipmentCode)}`}
                        className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
                      >
                        Mở chuyến {c.shipmentCode} →
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-rose-800">
                  Mỗi đơn chỉ thuộc 1 chuyến xe lạnh. Mở chuyến có sẵn ở trên hoặc hủy chuyến cũ trước khi tạo chuyến mới.
                </p>
              </section>
            )}
            {prefilledOrder && (
              <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-bold">
                  Đang tạo chuyến cho đơn {prefilledOrder.orderCode}
                </p>
                <p className="mt-1">
                  {prefilledOrder.receiverName} · {prefilledOrder.receiverPhone}
                </p>
                <p className="mt-1 leading-relaxed">
                  {prefilledOrder.receiverAddress}
                </p>
                <p className="mt-1.5 font-medium">
                  {prefilledOrder.items
                    .map((item) => `${item.qty} ${item.name}`)
                    .join("; ")}
                </p>
              </section>
            )}
            {!prefilledOrder && approvedLots.length > 0 && (
              <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                <label className="block space-y-1.5">
                  <span className="font-bold text-emerald-950">
                    Chọn nhanh từ Lô thu hoạch đã duyệt (chở về Kho)
                  </span>
                  <select
                    value={form.lotCode}
                    onChange={(event) => {
                      const code = event.target.value;
                      const lot = approvedLots.find((item) => item.code === code);
                      if (!lot) {
                        updateForm("lotCode", code);
                        return;
                      }
                      setForm((current) => ({
                        ...current,
                        lotCode: lot.code,
                        origin: lot.farmName || lot.farmCode || current.origin || "Nông trại nguồn gốc",
                        destination: current.destinationWarehouseId ? current.destination : "",
                        productSummary: lot.product,
                      }));
                    }}
                    className="field bg-white"
                  >
                    <option value="">-- Chọn lô thu hoạch để điền sẵn (tùy chọn) --</option>
                    {approvedLots.map((lot) => (
                      <option key={lot.code} value={lot.code}>
                        #{lot.code} — {lot.product} ({lot.qty} {lot.unit || "kg"}) • {lot.transportStatus || "Chưa vận chuyển"}
                      </option>
                    ))}
                  </select>
                </label>
              </section>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Mã chuyến (tự tạo nếu bỏ trống)">
                <input
                  value={form.shipmentCode}
                  onChange={(event) =>
                    updateForm("shipmentCode", event.target.value)
                  }
                  placeholder="SHIP-9022"
                  className="field"
                />
              </Field>
              <Field label="Mã đơn hàng">
                <input
                  value={prefilledOrder ? form.orderCodes.join(", ") : orderCodesInput}
                  readOnly={Boolean(prefilledOrder)}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setOrderCodesInput(raw);
                    updateForm(
                      "orderCodes",
                      raw
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean)
                    );
                  }}
                  placeholder="AGRI-8841, AGRI-8842"
                  className="field read-only:bg-gray-50 read-only:text-gray-500"
                />
              </Field>
              <Field label="Tài xế *">
                <input
                  required
                  value={form.driverName}
                  onChange={(event) =>
                    updateForm("driverName", event.target.value)
                  }
                  placeholder="Họ tên tài xế"
                  className="field"
                />
              </Field>
              <Field label="Số điện thoại">
                <input
                  value={form.driverPhone}
                  onChange={(event) =>
                    updateForm("driverPhone", event.target.value)
                  }
                  placeholder="09xx xxx xxx"
                  className="field"
                />
              </Field>
              <Field label="Biển số xe *">
                <input
                  required
                  value={form.vehicleNumber}
                  onChange={(event) =>
                    updateForm("vehicleNumber", event.target.value)
                  }
                  placeholder="49C-184.92"
                  className="field"
                />
              </Field>
              <Field label="Nhiệt độ xuất phát (°C)">
                <input
                  type="number"
                  step="0.1"
                  value={form.temperatureC}
                  onChange={(event) =>
                    updateForm("temperatureC", Number(event.target.value))
                  }
                  className="field"
                />
              </Field>
            </div>
            {prefilledOrder && form.originWarehouseId ? (
              <div className="space-y-1">
                <span className="block text-[11px] font-bold text-gray-600">
                  Kho lấy hàng (đã đóng gói)
                </span>
                <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 text-xs">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <WarehouseIcon
                      size={16}
                      className="mt-0.5 shrink-0 text-emerald-700"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-gray-900">
                          {lockedOriginWarehouse?.name || form.origin}
                        </span>
                        {lockedOriginWarehouse?.code && (
                          <span className="rounded-md border border-emerald-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                            {lockedOriginWarehouse.code}
                          </span>
                        )}
                      </div>
                      {lockedOriginWarehouse?.location && (
                        <p className="flex items-center gap-1 text-[11px] text-gray-600">
                          <MapPin size={11} className="shrink-0 text-emerald-700" />
                          <span>{lockedOriginWarehouse.location}</span>
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    <Lock size={10} />
                    Cố định
                  </span>
                </div>
              </div>
            ) : (
              <>
                <Field label="Kho xuất phát (nếu lấy từ kho)">
                  <select
                    value={form.originWarehouseId ?? ""}
                    disabled={isLoadingWarehouses}
                    onChange={(event) => {
                      const warehouse = destinations.find((item) => item.id === event.target.value);
                      setForm((current) => ({
                        ...current,
                        originWarehouseId: warehouse?.id,
                        origin: warehouse ? warehouse.name : current.origin,
                        plannedQuantityKg: warehouse ? undefined : current.plannedQuantityKg,
                        destinationWarehouseId:
                          warehouse && current.destinationWarehouseId === warehouse.id
                            ? undefined
                            : current.destinationWarehouseId,
                      }));
                    }}
                    className="field"
                  >
                    <option value="">
                      {isLoadingWarehouses
                        ? "Đang đồng bộ danh mục kho..."
                        : "Chọn kho xuất (hoặc nhập điểm lấy hàng tại nông trại bên dưới)"}
                    </option>
                    {destinations.map((warehouse) => (
                      <option key={warehouse.id} value={warehouse.id}>
                        {warehouse.code ? `[${warehouse.code}] ` : ""}
                        {warehouse.name} · {warehouse.location}
                      </option>
                    ))}
                  </select>
                </Field>
                {!form.originWarehouseId && (
                  <Field label="Điểm xuất phát *">
                    <input
                      required
                      value={form.origin}
                      onChange={(event) => updateForm("origin", event.target.value)}
                      placeholder="Tên nông trại / địa điểm xuất phát"
                      className="field"
                    />
                  </Field>
                )}
              </>
            )}
            {!prefilledOrder && (
              <Field label="Kho đích">
                <select
                  value={form.destinationWarehouseId ?? ""}
                  disabled={isLoadingWarehouses}
                  onChange={(event) => {
                    const warehouse = destinations.find((item) => item.id === event.target.value);
                    setForm((current) => ({
                      ...current,
                      destinationWarehouseId: warehouse?.id,
                      destination: warehouse?.name ?? "",
                      plannedQuantityKg:
                        warehouse && !current.originWarehouseId
                          ? current.plannedQuantityKg
                          : undefined,
                    }));
                  }}
                  className="field"
                >
                  <option value="">
                    {isLoadingWarehouses ? "Đang đồng bộ danh mục kho..." : "Chọn kho trong danh mục"}
                  </option>
                  {destinations
                    .filter((warehouse) => warehouse.id !== form.originWarehouseId)
                    .map((warehouse) => (
                      <option key={warehouse.id} value={warehouse.id}>
                        {warehouse.code ? `[${warehouse.code}] ` : ""}
                        {warehouse.name} · {warehouse.location}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            {!form.destinationWarehouseId && (
              <Field label="Điểm giao *">
                <input
                  required
                  value={form.destination}
                  onChange={(event) => updateForm("destination", event.target.value)}
                  placeholder="Tên khách hàng / điểm nhận"
                  className="field"
                />
              </Field>
            )}
            {form.destinationWarehouseId && !form.originWarehouseId && form.lotCode.trim() && (
              <Field label={selectedHarvestLot ? "Khối lượng chuyến (kg) *" : "Khối lượng chuyến từ Farmer (kg)"}>
                <input
                  type="number"
                  required={!!selectedHarvestLot}
                  min="0.001"
                  step="0.001"
                  value={form.plannedQuantityKg ?? ""}
                  onChange={(event) => updateForm("plannedQuantityKg",
                    event.target.value ? Number(event.target.value) : undefined)}
                  className="field"
                  placeholder="Ví dụ 40"
                />
              </Field>
            )}
            <Field label="Hàng hóa *">
              <input
                required
                value={form.productSummary}
                onChange={(event) =>
                  updateForm("productSummary", event.target.value)
                }
                placeholder="Ví dụ: 240 kg Xà lách thủy canh"
                className="field"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Mã lô">
                <input
                  value={form.lotCode}
                  onChange={(event) =>
                    updateForm("lotCode", event.target.value)
                  }
                  placeholder="XL-2026-08"
                  className="field"
                />
              </Field>
              <Field label="Giờ xuất phát">
                <input
                  type="datetime-local"
                  value={form.dispatchTime}
                  onChange={(event) =>
                    updateForm("dispatchTime", event.target.value)
                  }
                  className="field"
                />
              </Field>
              <Field label="ETA">
                <input
                  type="datetime-local"
                  value={form.estimatedArrival}
                  onChange={(event) =>
                    updateForm("estimatedArrival", event.target.value)
                  }
                  className="field"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="rounded-xl px-3 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSubmitting || conflictingShipments.length > 0}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {isSubmitting ? "Đang tạo..." : "Tạo chuyến"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      <style jsx>{`
        .field {
          width: 100%;
          height: 2.5rem;
          border: 1px solid #e5e7eb;
          border-radius: 0.75rem;
          padding: 0 0.75rem;
          font-size: 0.75rem;
          outline: none;
          background: #fff;
        }
        .field:focus {
          border-color: #d97706;
          box-shadow: 0 0 0 4px rgba(217, 119, 6, 0.1);
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-bold text-gray-600">{label}</span>
      {children}
    </label>
  );
}
