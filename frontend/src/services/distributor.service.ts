import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";
import type {
  CreateShipmentInput,
  DistributorDashboardStats,
  DistributorProduct,
  DistributorShipment,
  DistributorShipmentItem,
  OrderFulfillment,
  OrderWarehousePreparation,
  ReceiveShipmentItemsInput,
  ShipmentReceipt,
  ShipmentStatus,
  TrackingEvent,
} from "@/features/distributor/types";
import type { ApiOrder } from "@/services/catalog.service";

type ApiPayload<T> = ApiResponse<T> | T;
type OrderPage = {
  content: ApiOrder[];
  totalPages: number;
  warehousePreparation: Record<string, OrderWarehousePreparation>;
};

function payload<T>(value: ApiPayload<T>) {
  return unpack(value);
}

export const distributorService = {
  async getOrders() {
    const getPage = async (page: number) => {
      const { data } = await api.get<ApiPayload<OrderPage>>("/distributor/orders", {
        params: { page, size: 100 },
      });
      return payload(data);
    };
    const first = await getPage(0);
    const pages = [first];
    for (let page = 1; page < first.totalPages; page++) {
      pages.push(await getPage(page));
    }
    return {
      orders: pages.flatMap((page) => page.content),
      warehousePreparation: Object.assign({}, ...pages.map((page) => page.warehousePreparation)) as Record<string, OrderWarehousePreparation>,
    };
  },

  async getOrder(code: string) {
    const { data } = await api.get<ApiPayload<ApiOrder>>(`/distributor/orders/${encodeURIComponent(code)}`);
    return payload(data);
  },

  async getDashboard(): Promise<DistributorDashboardStats> {
    const { data } = await api.get<ApiPayload<DistributorDashboardStats>>("/distributor/dashboard");
    return payload(data);
  },

  async getShipments(params?: { status?: ShipmentStatus }): Promise<DistributorShipment[]> {
    const { data } = await api.get<ApiPayload<DistributorShipment[]>>("/distributor/shipments", { params });
    return payload(data);
  },

  async getShipment(shipmentCode: string): Promise<DistributorShipment> {
    const { data } = await api.get<ApiPayload<DistributorShipment>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}`
    );
    return payload(data);
  },

  async createShipment(input: CreateShipmentInput): Promise<DistributorShipment> {
    const { data } = await api.post<ApiPayload<DistributorShipment>>("/distributor/shipments", input);
    return payload(data);
  },

  async updateShipmentStatus(
    shipmentCode: string,
    input: Pick<TrackingEvent, "status" | "location" | "temperatureC" | "humidityPercent" | "note" | "proofPhotoUrl">
  ): Promise<DistributorShipment> {
    const { data } = await api.put<ApiPayload<DistributorShipment>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}/status`,
      input
    );
    return payload(data);
  },

  async addTrackingEvent(
    shipmentCode: string,
    input: Omit<TrackingEvent, "id" | "eventTime">
  ): Promise<DistributorShipment> {
    const { data } = await api.post<ApiPayload<DistributorShipment>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}/tracking-events`,
      input
    );
    return payload(data);
  },

  async receiveShipment(shipmentCode: string, receipt: ShipmentReceipt): Promise<DistributorShipment> {
    const { data } = await api.post<ApiPayload<DistributorShipment>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}/receive`,
      receipt
    );
    return payload(data);
  },

  async getShipmentItems(shipmentCode: string): Promise<DistributorShipmentItem[]> {
    const { data } = await api.get<ApiPayload<DistributorShipmentItem[]>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}/items`
    );
    return payload(data);
  },

  async getOrderFulfillment(orderCode: string): Promise<OrderFulfillment> {
    const { data } = await api.get<ApiPayload<OrderFulfillment>>(
      `/distributor/orders/${encodeURIComponent(orderCode)}/fulfillment`
    );
    return payload(data);
  },

  async getProducts(): Promise<DistributorProduct[]> {
    const { data } = await api.get<ApiPayload<DistributorProduct[]>>("/distributor/products");
    return payload(data);
  },

  async receiveShipmentItems(
    shipmentCode: string,
    input: ReceiveShipmentItemsInput
  ): Promise<DistributorShipment> {
    const { data } = await api.post<ApiPayload<DistributorShipment>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}/receive-items`,
      input
    );
    return payload(data);
  },

  async reconcileShortage(shipmentCode: string, reason: string): Promise<DistributorShipment> {
    const { data } = await api.post<ApiPayload<DistributorShipment>>(
      `/distributor/shipments/${encodeURIComponent(shipmentCode)}/reconcile-shortage`,
      { reason }
    );
    return payload(data);
  },

  async getHistory(): Promise<DistributorShipment[]> {
    const { data } = await api.get<ApiPayload<DistributorShipment[]>>("/distributor/shipments/history");
    return payload(data);
  },

  async getNotifications(unreadOnly = false): Promise<DistributorNotification[]> {
    const { data } = await api.get<ApiPayload<DistributorNotification[]>>("/distributor/notifications", {
      params: unreadOnly ? { unreadOnly: true } : undefined,
    });
    return payload(data);
  },

  async markNotificationRead(id: string): Promise<DistributorNotification> {
    const { data } = await api.post<ApiPayload<DistributorNotification>>(
      `/distributor/notifications/${encodeURIComponent(id)}/read`
    );
    return payload(data);
  },

  async markAllNotificationsRead(): Promise<number> {
    const { data } = await api.post<ApiPayload<number>>("/distributor/notifications/read-all");
    return payload(data);
  },

  async getCodReconciliations(): Promise<CodReconciliationItem[]> {
    const { data } = await api.get<ApiPayload<CodReconciliationItem[]>>("/distributor/cod-reconciliations");
    return payload(data);
  },

  async collectCod(id: number, amount: number, evidence?: string, note?: string): Promise<CodReconciliationItem> {
    const { data } = await api.post<ApiPayload<CodReconciliationItem>>(
      `/distributor/cod-reconciliations/${id}/collect`,
      { amount, evidence, note }
    );
    return payload(data);
  },

  async handOverCod(id: number, amount: number, evidence?: string, note?: string): Promise<CodReconciliationItem> {
    const { data } = await api.post<ApiPayload<CodReconciliationItem>>(
      `/distributor/cod-reconciliations/${id}/handover`,
      { amount, evidence, note }
    );
    return payload(data);
  },

  async getIncidents(): Promise<ColdChainIncidentItem[]> {
    const { data } = await api.get<ApiPayload<ColdChainIncidentItem[]>>("/distributor/incidents");
    return payload(data);
  },
};

export type CodReconciliationItem = {
  id: number;
  orderId: number;
  shipmentId: number;
  expectedAmount: number;
  collectedAmount: number;
  handedOverAmount: number;
  discrepancyAmount: number;
  status: "PENDING_COLLECTION" | "COLLECTED" | "HANDED_OVER" | "VERIFIED" | "DISCREPANCY" | "CANCELLED";
  evidence?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  note?: string | null;
  createdAt: string;
};

export type ColdChainIncidentItem = {
  id: number;
  incidentCode: string;
  shipmentItemId: number;
  lotCode?: string | null;
  orderItemId: number;
  orderId: number;
  codReconciliationId?: number | null;
  returnShipmentId?: number | null;
  incidentType: string;
  status: string;
  evidence?: string | null;
  issueNote?: string | null;
  decision?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  inventoryAdjustmentNote?: string | null;
  refundAmount?: number | null;
  closedAt?: string | null;
  createdAt: string;
};

export type DistributorNotification = {
  id: string;
  type: string;
  title: string;
  content: string;
  referenceCode?: string | null;
  read: boolean;
  createdAt: string;
  readAt?: string | null;
};
