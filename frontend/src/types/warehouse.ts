export type WarehouseType = "COLD_HUB" | "REGIONAL_DEPOT" | "TRANSIT" | "AMBIENT";
export type ZoneType =
  | "FROZEN"
  | "CHILLED"
  | "AMBIENT"
  | "QUARANTINE"
  | "RECEIVING"
  | "DISPATCH";

export interface Warehouse {
  id: string;
  code?: string | null;
  name: string;
  region?: string | null;
  province?: string | null;
  warehouseType?: WarehouseType | string | null;
  contactPhone?: string | null;
  location: string;
  managerId?: string | null;
  managerName?: string | null;
  capacityTons: number;
  tempTargetC: number;
  humidityTarget: number;
  active: boolean;
  createdAt?: string;
}

export interface WarehouseDestination {
  id: string;
  code?: string | null;
  name: string;
  region?: string | null;
  province?: string | null;
  warehouseType?: string | null;
  location: string;
  capacityKg?: number | null;
  usedCapacityKg?: number | null;
  availableCapacityKg?: number | null;
}

export interface DefectReport {
  lotId: number | null;
  lotCode: string;
  productName: string;
  farmName?: string | null;
  declaredKg: number;
  receivedGoodKg: number;
  damagedKg: number;
  defectNote?: string | null;
  defectEvidenceUrl?: string | null;
  defectAckStatus: "PENDING" | "CONFIRMED" | "DISPUTED" | "RESOLVED" | string;
  defectAckNote?: string | null;
  defectAckAt?: string | null;
  defectResolutionNote?: string | null;
  defectResolvedBy?: string | null;
  defectResolvedAt?: string | null;
}

export interface PickupShipment {
  id: number;
  shipmentCode: string;
  status: string;
  driverName: string;
  driverPhone?: string | null;
  vehicleNumber: string;
  origin: string;
  destination: string;
  orderCodes?: string | null;
  productSummary: string;
  temperatureC?: number | null;
  handedOver: boolean;
  estimatedArrival?: string | null;
  createdAt?: string | null;
}

export interface PendingWarehouseOrder {
  id: number;
  orderCode: string;
  lotCode?: string | null;
  createdAt?: string | null;
  receiverName: string;
  receiverPhone?: string | null;
  receiverAddress: string;
  productSummary: string;
  itemCount: number;
  deliverySlot?: string | null;
  total: number;
  status: string;
  preparationStatus:
    | "NOT_PREPARED"
    | "RESERVED"
    | "PARTIALLY_DISPATCHED"
    | "DISPATCHED"
    | "HANDED_OVER"
    | string;
  preparationWarehouses?: string | null;
  hasReservationInThisWarehouse: boolean;
  activeReservationId?: string | null;
  packingDocumentId?: string | null;
  shipmentCode?: string | null;
  shipmentStatus?: string | null;
  shipmentDriverName?: string | null;
  shipmentVehicleNumber?: string | null;
  shipmentTemperatureC?: number | null;
  stockAvailabilityHere?: "FULL" | "PARTIAL" | "NONE" | string;
  suggestedWarehouses?: string | null;
}

export interface RejectOrderResult {
  orderId: number;
  orderCode: string;
  orderStatus: string;
  cancelReason: string;
  warehouseName: string;
  customerNotifiedEmail?: string | null;
}

export type WarehouseInput = Pick<
  Warehouse,
  "name" | "location" | "capacityTons" | "tempTargetC" | "humidityTarget"
> & {
  managerId?: string | null;
  code?: string | null;
  region?: string | null;
  province?: string | null;
  warehouseType?: string | null;
  contactPhone?: string | null;
};

export interface WarehouseCapacity {
  warehouseId: string;
  capacityTons: number;
  allocatedCapacityTons: number;
  unallocatedCapacityTons: number;
}

export interface WarehouseZone {
  id: string;
  warehouseId: string;
  code: string;
  name: string;
  zoneType: ZoneType | string;
  capacityTons?: number | null;
  tempMinC: number;
  tempMaxC: number;
  humidityMin: number;
  humidityMax: number;
  colorHex: string;
  description?: string | null;
  active: boolean;
  locationCount: number;
  activeLocationCount: number;
  allocatedCapacityTons: number;
  onHandKg: number;
  reservedKg: number;
  availableKg: number;
  occupancyPercent: number;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseZoneInput {
  code: string;
  name: string;
  zoneType: ZoneType | string;
  capacityTons?: number | null;
  tempMinC: number;
  tempMaxC: number;
  humidityMin: number;
  humidityMax: number;
  colorHex?: string;
  description?: string | null;
}

export interface ManagerOption {
  id: string;
  fullName: string;
  email: string;
  roles: string[];
}

export interface RegionSummary {
  region: string;
  warehouseCount: number;
  activeWarehouseCount: number;
  capacityKg: number;
  onHandKg: number;
  reservedKg: number;
  availableKg: number;
  occupancyPercent: number;
  openAlerts: number;
  expiringLots: number;
}

export interface WarehouseSummary {
  id: string;
  code?: string | null;
  name: string;
  region: string;
  province?: string | null;
  warehouseType: string;
  location: string;
  contactPhone?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  active: boolean;
  capacityTons: number;
  capacityKg: number;
  allocatedCapacityTons: number;
  tempTargetC: number;
  humidityTarget: number;
  onHandKg: number;
  reservedKg: number;
  availableKg: number;
  occupancyPercent: number;
  zoneCount: number;
  locationCount: number;
  activeLocationCount: number;
  expiringLotCount: number;
  heldLotCount: number;
  openAlertCount: number;
  criticalAlertCount: number;
  pendingDraftCount: number;
  inTransitIncomingCount: number;
  latestTempC?: number | null;
  latestHumidity?: number | null;
  sensorOnlineCount: number;
  sensorTotalCount: number;
}

export interface NetworkOverview {
  generatedAt: string;
  totalWarehouses: number;
  activeWarehouses: number;
  totalZones: number;
  totalLocations: number;
  totalCapacityKg: number;
  totalOnHandKg: number;
  totalReservedKg: number;
  totalAvailableKg: number;
  networkOccupancyPercent: number;
  totalExpiringLots: number;
  totalHeldLots: number;
  totalOpenAlerts: number;
  totalCriticalAlerts: number;
  totalInTransitTransfers: number;
  regions: RegionSummary[];
  warehouses: WarehouseSummary[];
}

export interface NetworkStockItem {
  balanceId: string;
  warehouseId: string;
  warehouseCode?: string | null;
  warehouseName: string;
  region: string;
  zoneId?: string | null;
  zoneCode?: string | null;
  zoneName?: string | null;
  zoneType?: string | null;
  locationId: string;
  locationCode: string;
  locationName: string;
  lotId: string;
  lotCode: string;
  productId: string;
  productName?: string;
  expiryDate: string;
  quantityKg: number;
  reservedKg: number;
  availableKg: number;
  held: boolean;
  receivedAt: string;
}

export interface ReconcileReport {
  warehouseId: string;
  ledgerKg: number;
  balanceKg: number;
  diffKg: number;
  staleDrafts: number;
  staleReservations: number;
  expiredReservations: number;
}

export interface StorageLocation {
  id: string;
  warehouseId: string;
  zoneId?: string | null;
  zoneCode?: string | null;
  zoneName?: string | null;
  zoneType?: string | null;
  zoneColorHex?: string | null;
  code: string;
  name: string;
  capacityTons: number;
  tempTargetC: number;
  humidityTarget: number;
  active: boolean;
}
export type LocationInput = Pick<
  StorageLocation,
  "code" | "name" | "capacityTons" | "tempTargetC" | "humidityTarget"
> & { zoneId?: string | null };
export interface LotSummary {
  id: string;
  productId: string;
  productName?: string;
  lotCode: string;
  expiryDate: string;
  initialQuantity: number;
  unit: string;
  status: string;
  receivedKg?: number;
  damagedKg?: number;
  remainingReceivableKg?: number;
  transportStatus?: string;
  targetWarehouseId?: string | null;
  targetWarehouseName?: string | null;
  farmName?: string | null;
  shipmentCode?: string;
  shipmentStatus?: "IN_TRANSIT" | "DELIVERED";
  shipmentDriverName?: string | null;
  shipmentVehicleNumber?: string | null;
  shipmentTemperatureC?: number | null;
  shipmentDestination?: string | null;
}
export interface Balance {
  id: string;
  warehouseId: string;
  locationId: string;
  lotId: string;
  productId: string;
  productName?: string;
  lotCode: string;
  expiryDate: string;
  quantityKg: number;
  reservedKg: number;
  availableKg: number;
  held: boolean;
  receivedAt: string;
}
export interface ProductOption {
  productId: string;
  productName: string;
}
export type DocumentType =
  | "INBOUND"
  | "OUTBOUND"
  | "COUNT"
  | "ADJUSTMENT"
  | "TRANSFER"
  | "RETURN_IN"
  | "DISPOSAL";

export type WarehouseAccessRole = "MANAGER" | "OPERATOR" | "VIEWER";

export interface WarehouseGrant {
  warehouseId: string;
  warehouseCode?: string | null;
  warehouseName: string;
  region?: string | null;
  accessRole: WarehouseAccessRole;
}

export interface MyWarehouseAccess {
  scopeMode: "ADMIN" | "SCOPED" | "NETWORK_FALLBACK";
  canCreateWarehouse: boolean;
  grants: WarehouseGrant[];
}

export interface WarehouseStaffAssignment {
  id: string | null;
  warehouseId: string;
  userId: string;
  fullName: string;
  email: string;
  accessRole: WarehouseAccessRole;
  assignedBy: string;
  createdAt?: string | null;
}

export interface WarehouseStaffAssignmentInput {
  userId: string;
  accessRole: WarehouseAccessRole;
}

export interface SecurityAuditLog {
  id: string;
  warehouseId?: string | null;
  actor: string;
  action: string;
  outcome: "ALLOW" | "DENY" | string;
  httpMethod?: string | null;
  requestUri?: string | null;
  clientIp?: string | null;
  detail?: string | null;
  createdAt: string;
}
export interface DocumentLine {
  id?: string;
  lotId: string;
  lotCode?: string | null;
  productName?: string | null;
  locationId: string;
  targetLocationId?: string | null;
  quantityKg: number;
  expectedKg?: number;
  receivedKg?: number;
  damagedKg?: number;
  defectReason?: string | null;
  defectEvidenceUrl?: string | null;
}
export interface WarehouseDocument {
  id: string;
  warehouseId: string;
  targetWarehouseId?: string;
  reservationId?: string;
  type: DocumentType;
  status:
    | "DRAFT"
    | "CONFIRMED"
    | "CANCELLED"
    | "HANDED_OVER"
    | "IN_TRANSIT"
    | "RECEIVED";
  inTransit?: boolean;
  note?: string;
  handoverReference?: string;
  shipmentCode?: string;
  createdBy: string;
  confirmedBy?: string;
  createdAt: string;
  confirmedAt?: string;
  handoverBy?: string;
  handedOverAt?: string;
  receivedBy?: string;
  receivedAt?: string;
  receivingNote?: string;
  lines: DocumentLine[];
}
export interface DocumentInput {
  inTransit?: boolean;
  shipmentCode?: string;
  note: string;
  targetWarehouseId?: string | null;
  reservationId?: string | null;
  lines: DocumentLine[];
}
export interface Allocation {
  balanceId: string;
  lotId: string;
  locationId: string;
  lotCode: string;
  expiryDate: string;
  quantityKg: number;
  dispatchedKg?: number;
  productId?: string | null;
  productName?: string | null;
}
export interface Reservation {
  orderCode?: string;
  orderStatus?: string | null;
  id: string;
  orderId: number;
  status: string;
  expiresAt: string;
  lines: Allocation[];
}
export interface EligibleWarehouseOrder {
  id: number;
  orderCode: string;
  status: string;
  lines: {
    productId: string;
    productName?: string;
    demandKg: number | null;
    remainingKg: number | null;
    issue: string | null;
  }[];
}
export interface Inspection {
  id: string;
  balanceId: string;
  held: boolean;
  note: string;
  actor: string;
  createdAt: string;
}
export interface RiskRule {
  expiryWarningDays: number;
  staleDays: number;
  lowStockKg: number;
}
export interface RiskAlert {
  id: string;
  type: string;
  severity: string;
  message: string;
  status: string;
  updatedAt: string;
  locationId?: string | null;
  ruleId?: string | null;
  deviceId?: string | null;
  lotId?: string | null;
}
export interface AlertAction {
  id: string;
  status: string;
  note: string;
  actor: string;
  createdAt: string;
}
export interface Forecast {
  productId: string;
  productName?: string;
  availableKg: number;
  dailyOutboundKg: number;
  daysToClear?: number;
  earliestExpiry?: string;
  evidence: string;
  recommendation: string;
}
export interface Movement {
  id: string;
  lotId: string;
  locationId: string;
  documentId: string;
  type: string;
  deltaKg: number;
  balanceAfterKg: number;
  actor: string;
  occurredAt: string;
}
export interface WarehouseDashboard {
  onHandKg: number;
  reservedKg: number;
  availableKg: number;
  inboundKg: number;
  outboundKg: number;
  capacityKg: number;
  heldBalances: number;
  expiringBalances: number;
  openAlerts: number;
  draftDocuments: number;
  from: string;
  to: string;
  returnedKg?: number;
  disposedKg?: number;
}

export interface UnitConversion {
  productId: string;
  unit: string;
  kgPerUnit: number;
  updatedBy: string;
  updatedAt: string;
}
