import { api } from "@/lib/api";

export type ApiFarmItem = {
  id?: number | string;
  code: string;
  name: string;
  owner: string;
  ownerId?: string;
  phone?: string;
  address: string;
  province?: string;
  areaHectares: number;
  certStandard?: string;
  rating?: number;
  isDefault?: boolean;
  verificationStatus?: string;
  verificationDocType?: string;
  verificationDocUrl?: string;
  verificationDocUrls?: string[];
  verificationNote?: string;
  verificationDecisionReason?: string;
  verificationRequestId?: string;
};

export type ApiHarvestLot = {
  id?: number;
  code: string;
  product: string;
  productId?: string;
  plantingDate?: string;
  harvestDate: string;
  expiryDate?: string;
  qty: string;
  unit: string;
  status: string;
  statusColor?: string;
  cert?: string;
  cultivation?: string;
  farmName?: string;
  farmCode?: string;
  ownerId?: string;
  transportDestination?: string;
  transportStatus?: string;
  createdAt?: string;
};

export type LotTimelineEvent = {
  stage: string;
  time: string;
  note: string;
  badge?: string;
  operator?: string;
};

export type BatchChangeEvent = {
  code: string;
  product: string;
  status: string;
  statusColor?: string;
  transportStatus?: string;
  transportDestination?: string;
  actionType:
    | "ADMIN_APPROVED"
    | "ADMIN_REJECTED"
    | "DRIVER_PICKUP"
    | "WAREHOUSE_INBOUND"
    | "WAREHOUSE_ORDER_DEDUCT"
    | "WAREHOUSE_ORDER_RESTORE"
    | "WAREHOUSE_OUTBOUND"
    | "WAREHOUSE_TRANSFER"
    | "WAREHOUSE_ADJUST"
    | "STATUS_UPDATED"
    | (string & {});
  actorRole: "ADMIN" | "DISTRIBUTOR" | "WAREHOUSE" | "FARMER" | "CUSTOMER" | "SYSTEM" | (string & {});
  note?: string;
  timestamp: string;
};

export type ApiFarmingLog = {
  id?: number | string;
  batchCode: string;
  farmCode?: string;
  ownerId?: string;
  stage: string;
  time?: string;
  date?: string;
  action?: string;
  note?: string;
  notes?: string;
  materials?: string;
  materialsUsed?: string;
  proofImage?: string;
  image?: string;
  operator?: string;
  createdAt?: string;
};

export type ApiFarmCertificate = {
  id?: number | string;
  certNumber: string;
  name: string;
  farmCode?: string;
  farmName?: string;
  issuedBy?: string;
  issueDate?: string;
  expiryDate?: string;
  status?: string;
  daysLeft?: number;
  approvalStatus?: string;
  pendingRequestedExpiryDate?: string;
  pendingNewCertNumber?: string;
  pendingProofImage?: string;
  pendingNote?: string;
  submittedAt?: string;
  alertEmail?: string;
  adminNote?: string;
  ownerId?: string;
};

export type ApiForecastProductItem = {
  productId: string;
  productName: string;
  categoryCode: string;
  unit: string;
  farmCode: string;
  farmName: string;
  soldLast7Days: number;
  soldLast30Days: number;
  avgDailyDemand: number;
  seasonalMultiplier: number;
  seasonPhase: string;
  campaignBoostMultiplier: number;
  activeCampaignTitle?: string | null;
  currentSupply: number;
  predictedDemand: number;
  supplyGap: number;
  recommendedPrepQty: number;
  growthPercent: number;
  riskStatus: "DEFICIT" | "SURPLUS" | "BALANCED" | string;
  recommendation: string;
  dataBasis: string;
  confidencePercent: number;
};

export type ApiForecastTimelinePoint = {
  label: string;
  predictedDemand: number;
  supplyBaseline: number;
};

export type ApiDemandForecastResponse = {
  ownerId: string;
  farmCode: string;
  horizonDays: number;
  currentSeasonName: string;
  generatedAt: string;
  modelEngine: string;
  analyzedOrdersCount: number;
  totalPredictedDemand: number;
  totalAvailableSupply: number;
  deficitCount: number;
  surplusCount: number;
  balancedCount: number;
  executiveSummary: string;
  items: ApiForecastProductItem[];
  timeline: ApiForecastTimelinePoint[];
};

export type ApiWarehouseInventorySummary = {
  totalLotsInWarehouse: number;
  totalProducts: number;
  totalQuantityKg: number;
  totalAvailableKg: number;
  totalReservedKg: number;
  lowStockProductsCount: number;
  expiringSoonCount: number;
};

export type ApiWarehouseProductInventoryItem = {
  productName: string;
  unit: string;
  farmCode: string;
  farmName: string;
  totalQuantityKg: number;
  totalAvailableKg: number;
  totalReservedKg: number;
  lotCount: number;
  nearestExpiryDate: string | null;
  storefrontStockLeft: number | null;
  stockStatus: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK" | string;
};

export type ApiWarehouseLotInventoryItem = {
  balanceId: string;
  warehouseId: string;
  warehouseName: string;
  locationCode: string;
  locationName: string;
  lotId: string;
  lotCode: string;
  productName: string;
  farmCode: string;
  farmName: string;
  quantityKg: number;
  reservedKg: number;
  availableKg: number;
  expiryDate: string | null;
  daysUntilExpiry: number;
  held: boolean;
  receivedAt: string | null;
  status: string;
};

export type ApiWarehouseMovementItem = {
  id: string;
  type: string;
  lotId: string;
  lotCode: string;
  productName: string;
  warehouseName: string;
  deltaKg: number;
  balanceAfterKg: number;
  actor: string;
  occurredAt: string;
};

export type ApiFarmerWarehouseInventory = {
  summary: ApiWarehouseInventorySummary;
  products: ApiWarehouseProductInventoryItem[];
  lots: ApiWarehouseLotInventoryItem[];
  legacyLots?: Array<{
    lotCode: string;
    productName: string;
    reportedQuantity: string;
    unit: string;
    transportStatus: string;
  }>;
  recentMovements: ApiWarehouseMovementItem[];
};

export type ApiCropSeason = {
  id: number;
  ownerId: string;
  farmCode?: string;
  productName: string;
  categoryCode?: string;
  startMonth: number;
  endMonth: number;
  peakMultiplier?: number;
  allocatedHectares?: number;
  estimatedYieldKg?: number;
  notes?: string;
  active?: boolean;
  seasonCode?: "UPCOMING" | "IN_SEASON" | "LATE_SEASON" | "OFF_SEASON" | string;
  seasonLabel?: "Sắp vào mùa" | "Đang vào mùa" | "Cuối mùa" | "Hết mùa" | string;
  crossYear?: boolean;
  durationMonths?: number;
  effectiveDemandMultiplier?: number;
};

export type ApiPlannedCropItem = {
  productName: string;
  categoryCode: string;
  cropGroup: "PERENNIAL" | "SHORT_CYCLE" | string;
  cropGroupLabel: string;
  allocatedHectares: number;
  startMonth: number;
  endMonth: number;
  durationMonths: number;
  crossYear: boolean;
  estimatedYieldKg: number;
  demandMultiplier: number;
  recent30dSalesKg: number;
  historicalHarvestKg: number;
  reason: string;
  newlyDetected: boolean;
  monthlyPhases: ("PREPARE" | "PEAK" | "LATE" | "REST" | string)[];
};

export type ApiRotationSuggestion = {
  windowLabel: string;
  startMonth: number;
  endMonth: number;
  suggestedCrop: string;
  suggestedHectares: number;
  benefit: string;
};

export type ApiCropSeasonPlanResponse = {
  ownerId: string;
  farmCode: string;
  farmName: string;
  totalAreaHectares: number;
  totalAllocatedHectares: number;
  perennialHectares: number;
  shortCycleHectares: number;
  climateZone: string;
  climateSummary: string;
  existingSeasonsCount: number;
  analyzedOrdersCount: number;
  needsReplan: boolean;
  replanReasons: string[];
  executiveSummary: string;
  generatedAt: string;
  items: ApiPlannedCropItem[];
  overlapWarnings: string[];
  rotationSuggestions: ApiRotationSuggestion[];
};

export type ApiApplyCropSeasonPlanRequest = {
  ownerId?: string;
  farmCode: string;
  items: {
    productName: string;
    categoryCode?: string;
    startMonth: number;
    endMonth: number;
    allocatedHectares?: number;
    estimatedYieldKg?: number;
    peakMultiplier?: number;
    notes?: string;
  }[];
};

export type ApiProductItem = {
  id: string;
  name: string;
  price: number;
  oldPrice?: number;
  basePrice?: number | null;
  autoExpiryDiscountEnabled?: boolean | null;
  expiryDiscountPercent?: number | null;
  expiryDiscountReason?: string | null;
  unit: string;
  unitWeightKg?: number | null;
  stockSource?: "WAREHOUSE" | "FARM" | null;
  origin?: string;
  farm?: string;
  farmCode?: string;
  ownerId?: string;
  cert?: string;
  rating?: number;
  reviews?: number;
  harvest?: string;
  image?: string;
  categoryCode?: string;
  stockLeft?: number;
  batchCode?: string;
  description?: string;
};

export function parseFarmDocUrls(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .map((item) => (typeof item === "string" ? item.trim() : ""))
              .filter(Boolean)
              .map((item) => farmerService.resolveMediaUrl(item))
          )
        );
      }
    } catch {
      // Fallback to single string handling
    }
  }
  return [farmerService.resolveMediaUrl(trimmed)];
}

export function serializeFarmDocUrls(urls: string[]): string {
  const cleaned = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean)));
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0];
  return JSON.stringify(cleaned);
}

function normalizeFarmItem(farm: ApiFarmItem): ApiFarmItem {
  const urls = parseFarmDocUrls(farm.verificationDocUrl);
  return {
    ...farm,
    verificationDocUrls: urls,
    verificationDocUrl: urls.length > 0 ? serializeFarmDocUrls(urls) : undefined,
  };
}

export const farmerService = {
  resolveMediaUrl(rawUrl?: string): string {
    if (!rawUrl) return "";
    if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://") || rawUrl.startsWith("data:")) {
      return rawUrl;
    }
    const apiBase = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080/api/v1").replace(/\/api\/v1\/?$/, "");
    return rawUrl.startsWith("/") ? `${apiBase}${rawUrl}` : `${apiBase}/${rawUrl}`;
  },

  async uploadProofImage(
    file: File,
    params?: { ownerId?: string; category?: string }
  ): Promise<{ url: string; fileName: string; provider: string }> {
    const formData = new FormData();
    formData.append("file", file);
    if (params?.ownerId) formData.append("ownerId", params.ownerId);
    if (params?.category) formData.append("category", params.category);

    const res = await api.post<{
      success: boolean;
      message?: string;
      data?: { url: string; fileName: string; provider: string };
    }>("/farmer/uploads", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    if (!res.data?.success || !res.data?.data?.url) {
      throw new Error(res.data?.message || "Không thể tải ảnh minh chứng lên máy chủ");
    }
    return {
      ...res.data.data,
      url: farmerService.resolveMediaUrl(res.data.data.url),
    };
  },

  async getFarms(params?: { ownerId?: string }): Promise<ApiFarmItem[]> {
    const res = await api.get<ApiFarmItem[]>("/farmer/farms", { params });
    return (res.data || []).map((farm) => normalizeFarmItem(farm));
  },

  async createFarm(farm: Partial<ApiFarmItem>): Promise<ApiFarmItem> {
    const res = await api.post<{ success: boolean; message?: string; data?: ApiFarmItem }>("/farmer/farms", farm);
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể tạo nông trại");
    }
    return normalizeFarmItem(res.data.data);
  },

  async resubmitFarmVerification(
    idOrCode: string | number,
    payload: {
      verificationDocType: string;
      verificationDocUrl: string;
      verificationNote?: string;
    }
  ): Promise<ApiFarmItem> {
    const res = await api.post<{ success: boolean; message?: string; data?: ApiFarmItem }>(
      `/farmer/farms/${encodeURIComponent(String(idOrCode))}/land-docs`,
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể đính kèm hồ sơ giấy tờ đất canh tác");
    }
    return normalizeFarmItem(res.data.data);
  },

  async decideFarmVerification(
    idOrCode: string | number,
    payload: {
      action: "approve" | "reject" | "changes";
      reason?: string;
    }
  ): Promise<ApiFarmItem> {
    const res = await api.patch<{ success: boolean; message?: string; data?: ApiFarmItem }>(
      `/farmer/farms/${encodeURIComponent(String(idOrCode))}/verification-decision`,
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể cập nhật kết quả duyệt hồ sơ nông trại");
    }
    return normalizeFarmItem(res.data.data);
  },

  async updateFarm(idOrCode: string | number, farm: Partial<ApiFarmItem>): Promise<ApiFarmItem> {
    const res = await api.put<{ success: boolean; message?: string; data?: ApiFarmItem }>(
      `/farmer/farms/${encodeURIComponent(String(idOrCode))}`,
      farm
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể cập nhật nông trại");
    }
    return normalizeFarmItem(res.data.data);
  },

  async deleteFarm(idOrCode: string | number): Promise<void> {
    await api.delete(`/farmer/farms/${encodeURIComponent(String(idOrCode))}`);
  },

  async getBatches(params?: { ownerId?: string; farmCode?: string }): Promise<ApiHarvestLot[]> {
    const res = await api.get<ApiHarvestLot[]>("/farmer/batches", { params });
    return res.data;
  },

  async createBatch(lot: ApiHarvestLot): Promise<ApiHarvestLot> {
    const res = await api.post<{ success: boolean; message?: string; data?: ApiHarvestLot }>("/farmer/batches", lot);
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể tạo lô thu hoạch");
    }
    return res.data.data;
  },

  async addBatchLog(
    code: string,
    entry: { stage: string; time: string; note?: string; materials?: string; proofImage?: string; image?: string }
  ): Promise<{ stage: string; time: string; note: string; proofImage?: string }> {
    const res = await api.post<{ success: boolean; message?: string; data?: { stage: string; time: string; note: string; proofImage?: string } }>(
      `/farmer/batches/${encodeURIComponent(code)}/logs`,
      entry
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể đồng bộ nhật ký canh tác lên QR");
    }
    return res.data.data;
  },

  async getLogs(params?: { ownerId?: string; farmCode?: string; batchCode?: string }): Promise<ApiFarmingLog[]> {
    const res = await api.get<ApiFarmingLog[]>("/farmer/logs", { params });
    return (res.data || []).map((item) => ({
      ...item,
      proofImage: item.proofImage ? farmerService.resolveMediaUrl(item.proofImage) : undefined,
      image: item.image ? farmerService.resolveMediaUrl(item.image) : undefined,
    }));
  },

  async createLog(log: Partial<ApiFarmingLog>): Promise<ApiFarmingLog | undefined> {
    const res = await api.post<{ success: boolean; data?: ApiFarmingLog }>("/farmer/logs", log);
    return res.data?.data;
  },

  async deleteLog(id: string | number): Promise<void> {
    await api.delete(`/farmer/logs/${id}`);
  },

  async deleteBatch(code: string): Promise<void> {
    await api.delete(`/farmer/batches/${code}`);
  },

  async getBatchTimeline(code: string): Promise<LotTimelineEvent[]> {
    const res = await api.get<{ success: boolean; data?: LotTimelineEvent[] }>(
      `/farmer/batches/${encodeURIComponent(code)}/timeline`
    );
    return res.data?.data || [];
  },

  async updateBatchStatus(
    code: string,
    payload: {
      status?: string;
      statusColor?: string;
      transportStatus?: string;
      transportDestination?: string;
      adminNote?: string;
      actorRole?: string;
    }
  ): Promise<ApiHarvestLot> {
    const res = await api.patch<{ success: boolean; message?: string; data?: ApiHarvestLot }>(
      `/farmer/batches/${encodeURIComponent(code)}/status`,
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể cập nhật trạng thái lô");
    }
    return res.data.data;
  },

  async driverPickup(
    code: string,
    payload?: { driverName?: string; vehiclePlate?: string; destination?: string }
  ): Promise<ApiHarvestLot> {
    const res = await api.post<{ success: boolean; message?: string; data?: ApiHarvestLot }>(
      `/farmer/batches/${encodeURIComponent(code)}/driver-pickup`,
      payload || {}
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể thực hiện tiếp nhận lô hàng");
    }
    return res.data.data;
  },

  async addBatchTimelineEvent(
    code: string,
    event: {
      stage: string;
      time?: string;
      note?: string;
      badge?: string;
      operator?: string;
    }
  ): Promise<LotTimelineEvent> {
    const res = await api.post<{ success: boolean; message?: string; data?: LotTimelineEvent }>(
      `/farmer/batches/${encodeURIComponent(code)}/timeline-events`,
      event
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể thêm sự kiện vòng đời");
    }
    return res.data.data;
  },

  async uploadProductImage(file: File, ownerId?: string): Promise<string> {
    const res = await farmerService.uploadProofImage(file, { ownerId, category: "product" });
    return res.url;
  },

  async getProducts(params?: { ownerId?: string; farmCode?: string; category?: string; scope?: string }): Promise<ApiProductItem[]> {
    const res = await api.get<ApiProductItem[]>("/products", { params });
    return res.data;
  },

  async createProduct(product: Partial<ApiProductItem>): Promise<ApiProductItem> {
    const res = await api.post<ApiProductItem>("/products", product);
    return res.data;
  },

  async deleteProduct(id: string): Promise<void> {
    await api.delete(`/products/${id}`);
  },

  async toggleAutoExpiryDiscount(productId: string, enabled: boolean): Promise<ApiProductItem> {
    const res = await api.patch<{ success: boolean; message?: string; data?: ApiProductItem }>(
      `/farmer/products/${encodeURIComponent(productId)}/auto-expiry-discount`,
      null,
      { params: { enabled } }
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể cập nhật cài đặt giảm giá cận HSD");
    }
    return res.data.data;
  },

  async syncExpiryDiscounts(): Promise<{ updated: number; message: string }> {
    const res = await api.post<{ success: boolean; message?: string; data?: number }>(
      "/farmer/products/sync-expiry-discount"
    );
    return {
      updated: Number(res.data?.data ?? 0),
      message: res.data?.message || "Đã quét & đồng bộ giá cận HSD.",
    };
  },
  async notifyCertExpiry(payload: {
    certName: string;
    certNumber: string;
    farmName: string;
    daysLeft: number;
    expiryDate: string;
    toEmail?: string;
  }): Promise<{ success: boolean; message: string; data?: Record<string, unknown> }> {
    const res = await api.post<{ success: boolean; message: string; data?: Record<string, unknown> }>(
      "/farmer/certificates/notify-expiry",
      payload
    );
    return res.data;
  },

  async getCertificates(params?: { ownerId?: string; farmCode?: string }): Promise<ApiFarmCertificate[]> {
    const res = await api.get<ApiFarmCertificate[]>("/farmer/certificates", { params });
    return (res.data || []).map((cert) => ({
      ...cert,
      pendingProofImage: cert.pendingProofImage
        ? farmerService.resolveMediaUrl(cert.pendingProofImage)
        : undefined,
    }));
  },

  async saveCertificate(cert: Partial<ApiFarmCertificate>): Promise<ApiFarmCertificate | undefined> {
    const res = await api.post<{ success: boolean; data?: ApiFarmCertificate }>("/farmer/certificates", cert);
    return res.data?.data;
  },

  async renewCertificate(payload: {
    certNumber: string;
    newCertNumber?: string;
    requestedExpiryDate: string;
    proofImage?: string;
    note?: string;
  }): Promise<ApiFarmCertificate> {
    const res = await api.post<{ success: boolean; message?: string; data?: ApiFarmCertificate }>(
      "/farmer/certificates/renew",
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể nộp hồ sơ gia hạn chứng chỉ");
    }
    return res.data.data;
  },

  async decideCertificate(
    certNumber: string,
    payload: { action: "approve" | "reject"; adminNote?: string; newCertNumber?: string; approvedExpiryDate?: string }
  ): Promise<ApiFarmCertificate> {
    const res = await api.patch<{ success: boolean; message?: string; data?: ApiFarmCertificate }>(
      `/farmer/certificates/${encodeURIComponent(certNumber)}/decision`,
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể cập nhật phê duyệt chứng chỉ");
    }
    return res.data.data;
  },

  async triggerCertAutoScan(): Promise<{ success: boolean; message?: string; data?: Record<string, unknown> }> {
    const res = await api.post<{ success: boolean; message?: string; data?: Record<string, unknown> }>("/farmer/certificates/trigger-auto-scan");
    return res.data;
  },

  async deleteCertificate(certNumber: string): Promise<void> {
    await api.delete(`/farmer/certificates/${encodeURIComponent(certNumber)}`);
  },

  async getDemandForecast(params?: {
    ownerId?: string;
    farmCode?: string;
    horizonDays?: 7 | 14 | 30;
  }): Promise<ApiDemandForecastResponse> {
    const res = await api.get<{
      success: boolean;
      message?: string;
      data?: ApiDemandForecastResponse;
    }>("/farmer/ai/demand-forecast", { params });
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể tải dữ liệu dự báo nhu cầu AI");
    }
    return res.data.data;
  },

  async askForecastAdvisor(
    forecast: ApiDemandForecastResponse,
    question?: string
  ): Promise<{ advice: string; model: string }> {
    const res = await fetch("/api/farmer-forecast-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forecast, question }),
    });
    if (!res.ok) {
      throw new Error("Không thể kết nối trợ lý chiến lược AI");
    }
    return (await res.json()) as { advice: string; model: string };
  },

  async getWarehouseInventory(params?: {
    ownerId?: string;
    farmCode?: string;
  }): Promise<ApiFarmerWarehouseInventory> {
    const res = await api.get<{
      success: boolean;
      message?: string;
      data?: ApiFarmerWarehouseInventory;
    }>("/farmer/warehouse-inventory", { params });
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể tải dữ liệu tồn kho nông sản");
    }
    return res.data.data;
  },

  async getCropSeasons(params?: {
    ownerId?: string;
    farmCode?: string;
    month?: number;
  }): Promise<ApiCropSeason[]> {
    const res = await api.get<ApiCropSeason[]>("/farmer/seasons", { params });
    return res.data || [];
  },

  async createCropSeason(payload: Partial<ApiCropSeason>): Promise<ApiCropSeason> {
    const res = await api.post<{ success: boolean; message?: string; data?: ApiCropSeason }>(
      "/farmer/seasons",
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể tạo cấu hình mùa vụ");
    }
    return res.data.data;
  },

  async updateCropSeason(id: number, payload: Partial<ApiCropSeason>): Promise<ApiCropSeason> {
    const res = await api.put<{ success: boolean; message?: string; data?: ApiCropSeason }>(
      `/farmer/seasons/${id}`,
      payload
    );
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể cập nhật cấu hình mùa vụ");
    }
    return res.data.data;
  },

  async deleteCropSeason(id: number): Promise<void> {
    await api.delete(`/farmer/seasons/${id}`);
  },

  async generateAiSeasonPlan(params?: {
    ownerId?: string;
    farmCode?: string;
  }): Promise<ApiCropSeasonPlanResponse> {
    const res = await api.get<{
      success: boolean;
      message?: string;
      data?: ApiCropSeasonPlanResponse;
    }>("/farmer/seasons/ai-plan", { params, timeout: 20000 });
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể tạo đề xuất lịch mùa vụ AI");
    }
    return res.data.data;
  },

  async applyAiSeasonPlan(payload: ApiApplyCropSeasonPlanRequest): Promise<ApiCropSeason[]> {
    const res = await api.post<{
      success: boolean;
      message?: string;
      data?: ApiCropSeason[];
    }>("/farmer/seasons/ai-apply", payload);
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không thể áp dụng lịch mùa vụ AI");
    }
    return res.data.data;
  },
};
