import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";
import type {
  Warehouse,
  WarehouseDestination,
  WarehouseInput,
  WarehouseCapacity,
  WarehouseZone,
  WarehouseZoneInput,
  ManagerOption,
  NetworkOverview,
  NetworkStockItem,
  ReconcileReport,
  StorageLocation,
  LocationInput,
  Balance,
  ProductOption,
  LotSummary,
  DocumentType,
  WarehouseDocument,
  DocumentInput,
  Reservation,
  EligibleWarehouseOrder,
  Allocation,
  Inspection,
  RiskAlert,
  RiskRule,
  AlertAction,
  Forecast,
  Movement,
  WarehouseDashboard,
  UnitConversion,
  MyWarehouseAccess,
  WarehouseStaffAssignment,
  WarehouseStaffAssignmentInput,
  SecurityAuditLog,
  DefectReport,
  PickupShipment,
  PendingWarehouseOrder,
  RejectOrderResult,
} from "@/types/warehouse";

async function get<T>(url: string, params?: object) {
  return unpack((await api.get<ApiResponse<T>>(url, { params })).data);
}
async function post<T>(url: string, body?: object) {
  return unpack((await api.post<ApiResponse<T>>(url, body)).data);
}
async function put<T>(url: string, body?: object) {
  return unpack((await api.put<ApiResponse<T>>(url, body)).data);
}
async function del(url: string) {
  await api.delete(url);
}

const path = (id: string) => "/warehouses/" + id;

export const warehouseService = {
  all: () => get<Warehouse[]>("/warehouses"),
  destinations: () => get<WarehouseDestination[]>("/warehouses/destinations"),
  networkOverview: (region?: string) =>
    get<NetworkOverview>(
      "/warehouses/network/overview",
      region ? { region } : undefined
    ),
  networkInventory: (params?: {
    q?: string;
    region?: string;
    warehouseId?: string;
    zoneType?: string;
  }) => get<NetworkStockItem[]>("/warehouses/network/inventory", params),
  managers: () => get<ManagerOption[]>("/warehouses/network/managers"),
  myAccess: () => get<MyWarehouseAccess>("/warehouses/my-access"),
  assignments: (id: string) =>
    get<WarehouseStaffAssignment[]>(path(id) + "/assignments"),
  upsertAssignment: (id: string, input: WarehouseStaffAssignmentInput) =>
    put<WarehouseStaffAssignment>(path(id) + "/assignments", input),
  removeAssignment: (id: string, userId: string) =>
    del(path(id) + "/assignments/" + userId),
  securityAudit: (id: string) =>
    get<SecurityAuditLog[]>(path(id) + "/security-audit"),
  capacity: (id: string) => get<WarehouseCapacity>(path(id) + "/capacity"),
  uploadDefectEvidence: async (id: string, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    const res = await api.post<
      ApiResponse<{ id?: string; url: string; fileName: string; contentType: string; sizeBytes: number }>
    >(path(id) + "/evidence-uploads", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return unpack(res.data);
  },
  defectReports: (id: string) => get<DefectReport[]>(path(id) + "/defect-reports"),
  pickupShipments: (id: string) => get<PickupShipment[]>(path(id) + "/pickup-shipments"),
  pendingOrders: (id: string) => get<PendingWarehouseOrder[]>(path(id) + "/pending-orders"),
  rejectOrder: (id: string, reservationId: string, reason: string) =>
    post<RejectOrderResult>(
      path(id) + "/reservations/" + reservationId + "/reject-order",
      { reason }
    ),
  rejectOpenOrder: (id: string, orderId: number, reason: string) =>
    post<RejectOrderResult>(path(id) + "/orders/" + orderId + "/reject", {
      reason,
    }),
  resolveDefectReport: (
    id: string,
    lotCode: string,
    note: string,
    evidenceUrl?: string,
    faultParty?: string,
    resolutionAction?: string
  ) =>
    post<DefectReport>(
      path(id) + "/defect-reports/" + encodeURIComponent(lotCode) + "/resolve",
      {
        note,
        ...(evidenceUrl ? { evidenceUrl } : {}),
        ...(faultParty ? { faultParty } : {}),
        ...(resolutionAction ? { resolutionAction } : {}),
      }
    ),
  zones: (id: string) => get<WarehouseZone[]>(path(id) + "/zones"),
  saveZone: (id: string, input: WarehouseZoneInput, zoneId?: string) =>
    zoneId
      ? put<WarehouseZone>(path(id) + "/zones/" + zoneId, input)
      : post<WarehouseZone>(path(id) + "/zones", input),
  zoneStatus: (id: string, zoneId: string, active: boolean) =>
    put<WarehouseZone>(path(id) + "/zones/" + zoneId + "/status", { active }),
  save: (input: WarehouseInput, id?: string) =>
    id
      ? put<Warehouse>(path(id), input)
      : post<Warehouse>("/warehouses", input),
  status: (id: string, active: boolean) =>
    put<Warehouse>(path(id) + "/status", { active }),
  locations: (id: string) => get<StorageLocation[]>(path(id) + "/locations"),
  saveLocation: (id: string, input: LocationInput, locationId?: string) =>
    locationId
      ? put<StorageLocation>(path(id) + "/locations/" + locationId, input)
      : post<StorageLocation>(path(id) + "/locations", input),
  locationStatus: (id: string, locationId: string, active: boolean) =>
    put<StorageLocation>(path(id) + "/locations/" + locationId + "/status", {
      active,
    }),
  lots: (id: string, q?: string) =>
    get<LotSummary[]>(
      path(id) + "/inbound-receipts/eligible-lots",
      q ? { q } : undefined
    ),
  lotByCode: (id: string, code: string) =>
    get<LotSummary>(path(id) + "/inbound-receipts/eligible-lots/by-code", {
      code,
    }),
  stock: async (id: string, onlyAvailable = false) => {
    const balances = new Map<string, Balance>();
    for (let page = 0; ; page++) {
      const rows = await get<Balance[]>(path(id) + "/inventory", {
        page,
        size: 500,
        ...(onlyAvailable ? { onlyAvailable: true } : {}),
      });
      rows.forEach((row) => balances.set(row.id, row));
      if (rows.length < 500) return [...balances.values()];
    }
  },
  stockPage: (id: string, page = 0, q = "", size = 50) =>
    get<{ rows: Balance[]; hasNext: boolean }>(path(id) + "/inventory/search", {
      page,
      q,
      size,
    }),
  stockProducts: (id: string) => get<string[]>(path(id) + "/inventory/products"),
  stockProductOptions: (id: string) =>
    get<ProductOption[]>(path(id) + "/inventory/product-options"),
  stockLabels: (id: string, balanceIds: string[], lotIds: string[]) =>
    post<
      {
        balanceId: string;
        lotId: string;
        lotCode: string;
        productId: string;
        productName?: string;
      }[]
    >(path(id) + "/inventory/labels", { balanceIds, lotIds }),
  conversions: (id: string) =>
    get<UnitConversion[]>(path(id) + "/unit-conversions"),
  saveConversion: (
    id: string,
    input: Pick<UnitConversion, "productId" | "unit" | "kgPerUnit">
  ) => put<UnitConversion>(path(id) + "/unit-conversions", input),
  documents: (id: string, page = 0) =>
    get<WarehouseDocument[]>(path(id) + "/documents", { page }),
  createDocument: (id: string, type: DocumentType, input: DocumentInput) =>
    post<WarehouseDocument>(path(id) + "/documents/" + type, input),
  updateDocument: (id: string, documentId: string, input: DocumentInput) =>
    put<WarehouseDocument>(path(id) + "/documents/" + documentId, input),
  confirm: (id: string, documentId: string) =>
    put<WarehouseDocument>(path(id) + "/documents/" + documentId + "/confirm"),
  cancel: (id: string, documentId: string) =>
    put<WarehouseDocument>(path(id) + "/documents/" + documentId + "/cancel"),
  receive: (
    id: string,
    documentId: string,
    lines: { lineId: string; receivedKg: number; targetLocationId?: string }[],
    note: string
  ) =>
    put<WarehouseDocument>(path(id) + "/documents/" + documentId + "/receive", {
      lines,
      note,
    }),
  handover: (
    id: string,
    documentId: string,
    reference: string,
    shipmentCode?: string
  ) =>
    put<WarehouseDocument>(
      path(id) + "/documents/" + documentId + "/handover",
      { reference, shipmentCode }
    ),
  quickOutboundHandover: (
    id: string,
    input: {
      reservationId: string;
      reference?: string;
      shipmentCode?: string;
      note?: string;
    }
  ) => post<WarehouseDocument>(path(id) + "/documents/OUTBOUND/quick-handover", input),
  quickOutboundPack: (
    id: string,
    input: {
      reservationId: string;
      note?: string;
    }
  ) => post<WarehouseDocument>(path(id) + "/documents/OUTBOUND/quick-pack", input),
  fefo: (id: string, productId: string, quantityKg: number) =>
    post<Allocation[]>(path(id) + "/fefo", { productId, quantityKg }),
  reserve: (
    id: string,
    orderId: number,
    productId: string,
    quantityKg: number,
    ttlMinutes: number
  ) =>
    post<Reservation>(path(id) + "/reservations", {
      orderId,
      productId,
      quantityKg,
      ttlMinutes,
    }),
  prepareOrder: (id: string, orderId: number) =>
    post<Reservation>(path(id) + "/reservations/prepare-order/" + orderId),
  reservations: (id: string, page = 0) =>
    get<Reservation[]>(path(id) + "/reservations", { page }),
  lookupOrder: (id: string, reference: string) =>
    get<EligibleWarehouseOrder>(path(id) + "/eligible-orders/lookup", {
      reference,
    }),
  expiredPaidOrders: (id: string) =>
    get<EligibleWarehouseOrder[]>(path(id) + "/eligible-orders/expired-paid"),
  findReservation: (id: string, reservationId: string) =>
    get<Reservation>(path(id) + "/reservations/" + reservationId),
  release: (id: string, reservationId: string) =>
    put<Reservation>(path(id) + "/reservations/" + reservationId + "/release"),
  reconcile: (id: string, reservationId: string) =>
    put<Reservation>(
      path(id) + "/reservations/" + reservationId + "/reconcile"
    ),
  reconcileEndOfDay: (id: string) =>
    post<ReconcileReport>(path(id) + "/reconcile"),
  inspect: (id: string, balanceId: string, held: boolean, note: string) =>
    post<Inspection>(path(id) + "/inspections", { balanceId, held, note }),
  inspections: (id: string, page = 0) =>
    get<Inspection[]>(path(id) + "/inspections", { page }),
  rules: (id: string) => get<RiskRule>(path(id) + "/risk-rules"),
  saveRules: (id: string, rules: RiskRule) =>
    put<RiskRule>(path(id) + "/risk-rules", rules),
  alerts: (id: string) => get<RiskAlert[]>(path(id) + "/alerts"),
  refreshAlerts: (id: string) =>
    post<RiskAlert[]>(path(id) + "/alerts/refresh"),
  act: (id: string, alertId: string, status: string, note: string) =>
    put<RiskAlert>(path(id) + "/alerts/" + alertId, { status, note }),
  alertHistory: (id: string, alertId: string) =>
    get<AlertAction[]>(path(id) + "/alerts/" + alertId + "/history"),
  forecast: (id: string) => get<Forecast[]>(path(id) + "/forecast"),
  movements: (id: string, from: string, to: string, page = 0) =>
    get<Movement[]>(path(id) + "/movements", { from, to, page }),
  dashboard: (id: string, from: string, to: string) =>
    get<WarehouseDashboard>(path(id) + "/dashboard", { from, to }),
};
