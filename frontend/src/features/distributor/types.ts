export type ShipmentStatus =
  "PREPARING" | "IN_TRANSIT" | "DELIVERED" | "RECEIVED" | "CANCELLED";

export type OrderWarehousePreparation = {
  status: "RESERVED" | "PARTIALLY_DISPATCHED" | "DISPATCHED" | "HANDED_OVER";
  shipmentCodes: string[];
  totalWarehouses?: number;
  handedOverWarehouses?: number;
  warehouses?: {
    id: string;
    code?: string | null;
    name: string;
    location: string;
    handedOver: boolean;
  }[];
};

const preparationLabels: Record<OrderWarehousePreparation["status"], string> = {
  RESERVED: "Đang chuẩn bị hàng",
  PARTIALLY_DISPATCHED: "Đang đóng hàng (một phần)",
  DISPATCHED: "Đang đóng hàng",
  HANDED_OVER: "Đang chuyển đi",
};

export function warehousePreparationLabel(preparation?: OrderWarehousePreparation) {
  if (!preparation) return "Chờ Kho chuẩn bị hàng";
  const multiWhSuffix =
    (preparation.totalWarehouses ?? 0) > 1
      ? ` (${preparation.handedOverWarehouses ?? 0}/${preparation.totalWarehouses} kho)`
      : "";
  const whNames =
    preparation.warehouses && preparation.warehouses.length > 0
      ? " [" + preparation.warehouses.map((w) => w.name).join(", ") + "]"
      : "";
  const label = preparationLabels[preparation.status] + multiWhSuffix + whNames;
  return preparation.shipmentCodes.length
    ? label + " · " + preparation.shipmentCodes.join(", ")
    : label;
}

export type TrackingEvent = {
  id?: string | number;
  location: string;
  /** WGS84 coordinates supplied by the driver's approved GPS device/browser. */
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  temperatureC?: number;
  humidityPercent?: number;
  status: ShipmentStatus;
  note?: string;
  proofPhotoUrl?: string;
  eventTime: string;
};

export type ShipmentReceipt = {
  receiverName: string;
  receiverPhone?: string;
  note?: string;
  qrValue?: string;
  proofPhotoUrl?: string;
  receivedAt: string;
};

export type ShipmentItemStatus =
  | "ASSIGNED"
  | "READY_FOR_PICKUP"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "PARTIAL"
  | "DAMAGED"
  | "CANCELLED";

export type DistributorShipmentItem = {
  id: number;
  orderId?: number | null;
  orderCode?: string | null;
  orderItemId: number;
  productId?: string | null;
  productName?: string | null;
  sourceWarehouseId?: string | null;
  sourceWarehouseName?: string | null;
  lotCode?: string | null;
  qrCode?: string | null;
  scannedQrCode?: string | null;
  plannedQuantity: number;
  receivedQuantity: number;
  damagedQuantity: number;
  returnedQuantity: number;
  unit: string;
  itemStatus: ShipmentItemStatus;
  issueNote?: string | null;
  proofPhotoUrl?: string | null;
  receivedAt?: string | null;
  temperatureRequirement?: string | null;
  traceabilityUrl?: string | null;
  outboundDocumentId?: string | null;
  outboundDocumentLineId?: string | null;
  reservationId?: string | null;
  handoverReference?: string | null;
  handedOverAt?: string | null;
};

export type OrderFulfillment = {
  orderCode: string;
  orderStatus: string;
  items: {
    orderItemId: number;
    productId?: string | null;
    productName: string;
    orderedQuantity: number;
    allocatedQuantity: number;
    inTransitQuantity: number;
    deliveredQuantity: number;
    damagedQuantity: number;
    remainingQuantity: number;
    fulfillmentStatus: string;
    shipments: {
      shipmentItemId: number;
      shipmentCode: string;
      shipmentStatus: string;
      itemStatus: string;
      lotCode?: string | null;
      qrCode?: string | null;
      plannedQuantity: number;
      receivedQuantity: number;
      damagedQuantity: number;
      unit: string;
      actualArrival?: string | null;
    }[];
  }[];
};

export type DistributorProduct = {
  productId?: string | null;
  productName: string;
  lotCode?: string | null;
  shipmentCode?: string | null;
  orderCode?: string | null;
  fulfillmentStatus: string;
  itemStatus: string;
  storageTemperature?: string | null;
  expiryDate?: string | null;
  sourceWarehouse?: string | null;
  traceabilityUrl?: string | null;
  origin?: string | null;
  cert?: string | null;
  plannedQuantity?: number;
  unit?: string;
};

export type CreateShipmentItemInput = {
  orderItemId: number;
  sourceWarehouseId: string;
  outboundDocumentLineId?: string;
  reservationId?: string;
  lotCode?: string;
  qrCode?: string;
  plannedQuantity: number;
  unit?: string;
};

export type ReceiveShipmentItemsInput = {
  receiverName: string;
  receiverPhone?: string;
  receivedAt?: string;
  note?: string;
  proofPhotoUrl?: string;
  items: {
    shipmentItemId: number;
    scannedQrCode?: string;
    receivedQuantity: number;
    damagedQuantity?: number;
    itemStatus?: "DELIVERED" | "PARTIAL" | "DAMAGED";
    issueNote?: string;
    proofPhotoUrl?: string;
  }[];
};

export type DistributorShipment = {
  id?: string | number;
  shipmentCode: string;
  orderCodes: string[];
  driverName: string;
  driverPhone?: string;
  vehicleNumber: string;
  origin: string;
  destination: string;
  originWarehouseId?: string;
  destinationWarehouseId?: string;
  plannedQuantityKg?: number;
  receivedQuantityKg?: number;
  productSummary: string;
  lotCode: string;
  temperatureC: number;
  status: ShipmentStatus;
  dispatchTime?: string;
  estimatedArrival?: string;
  actualArrival?: string;
  createdAt?: string;
  trackingEvents: TrackingEvent[];
  receipt?: ShipmentReceipt;
  warehousePreparation?: Record<string, OrderWarehousePreparation>;
};

export type CreateShipmentInput = Pick<
  DistributorShipment,
  | "orderCodes"
  | "driverName"
  | "driverPhone"
  | "vehicleNumber"
  | "origin"
  | "destination"
  | "originWarehouseId"
  | "destinationWarehouseId"
  | "plannedQuantityKg"
  | "productSummary"
  | "lotCode"
  | "temperatureC"
  | "dispatchTime"
  | "estimatedArrival"
> & {
  shipmentCode?: string;
  items?: CreateShipmentItemInput[];
};

export type DistributorDashboardStats = {
  activeShipments: number;
  preparingShipments: number;
  deliveredToday: number;
  pendingReceipts: number;
  averageTemperatureC?: number;
  pendingDeliveryOrders?: number;
  deliveredThisMonth?: number;
  overdueShipments?: number;
  expiringLots?: number;
};

export const shipmentStatusLabel: Record<ShipmentStatus, string> = {
  PREPARING: "Đang chuẩn bị",
  IN_TRANSIT: "Đang vận chuyển",
  DELIVERED: "Đã giao - chờ tiếp nhận",
  RECEIVED: "Đã tiếp nhận",
  CANCELLED: "Đã hủy",
};

export const shipmentStatusClass: Record<ShipmentStatus, string> = {
  PREPARING: "bg-sky-50 text-sky-700 border-sky-200",
  IN_TRANSIT: "bg-amber-50 text-amber-800 border-amber-200",
  DELIVERED: "bg-violet-50 text-violet-700 border-violet-200",
  RECEIVED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-700 border-rose-200",
};

/** Lifecycle status may only move forward; tracking updates do not change it. */
export const shipmentStatusTransitions: Record<
  ShipmentStatus,
  ShipmentStatus[]
> = {
  PREPARING: ["IN_TRANSIT", "CANCELLED"],
  IN_TRANSIT: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["RECEIVED"],
  RECEIVED: [],
  CANCELLED: [],
};

export function nextShipmentStatuses(status: ShipmentStatus) {
  return shipmentStatusTransitions[status];
}

export function toShipmentStatus(value: string | undefined): ShipmentStatus {
  const normalized = value?.toUpperCase();
  if (
    normalized === "PREPARING" ||
    normalized === "IN_TRANSIT" ||
    normalized === "DELIVERED" ||
    normalized === "RECEIVED" ||
    normalized === "CANCELLED"
  ) {
    return normalized;
  }
  return "PREPARING";
}
