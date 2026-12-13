import { api } from "@/lib/api";

export type ApiCategory = {
  id: number;
  code: string;
  name: string;
  description: string;
  tag: string;
  tagColor: string;
  image: string;
  displayOrder: number;
};

export type ApiProduct = {
  id: string;
  name: string;
  price: number;
  oldPrice: number;
  unit: string;
  unitWeightKg?: number | null;
  stockSource?: "WAREHOUSE" | "FARM" | null;
  origin: string;
  farm: string;
  cert: string;
  rating: number;
  reviews: number;
  harvest: string;
  image: string;
  categoryCode: string;
  stockLeft: number;
  batchCode: string;
  description: string;
  cultivation: string;
  temperature: string;
  pesticide: string;
  packaging: string;
  active: boolean;
  featured: boolean;
};

export type ApiVoucher = {
  id: number;
  code: string;
  title: string;
  description: string;
  badge: string;
  badgeColor: string;
  discount: string;
  minOrder: string;
  minTier?: string;
  maxDiscount?: number | null;
  firstOrderOnly?: boolean | null;
  applicableCert?: string | null;
  exp: string;
  ownerEmail?: string | null;
  active: boolean;
};

export type VoucherEligibilitySummary = {
  userTier: string;
  nonCancelledOrderCount: number;
  firstOrderEligible: boolean;
  usedCodes: string[];
};

export type ApiTraceability = {
  id: number;
  batchCode: string;
  productName: string;
  farmName: string;
  location: string;
  harvestDate: string;
  certType: string;
  labResult: string;
  tempAvg: string;
  inspector: string;
  timelineJson?: string;
};

export type ApiOrderItem = {
  name: string;
  productId?: string;
  origin?: string;
  cert?: string;
  qty: string;
  price: number;
  image?: string;
  lotCodes?: string | null;
};

export type ApiOrder = {
  id: number;
  orderCode: string;
  userEmail: string;
  receiverName: string;
  receiverPhone: string;
  receiverAddress: string;
  deliverySlot: string;
  deliveryNote?: string;
  driverName?: string;
  driverPhone?: string;
  status:
    | "PENDING_PAYMENT"
    | "PAID"
    | "CONFIRMED"
    | "PREPARING"
    | "SHIPPING"
    | "DELIVERED"
    | "COMPLETED"
    | "CANCELLED"
    | "REFUNDED"
    | "PENDING";
  paymentMethod: string;
  /** Trạng thái có thể chuyển tới, do backend tính (OrderStatusRules). */
  allowedNextStatuses?: string[];
  voucherUsed?: string;
  cancelReason?: string;
  cancelledAt?: string;
  paidAt?: string;
  paymentRef?: string;
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  pointsAwarded: number;
  lotCode: string;
  createdAt: string;
  paymentExpiresAt?: string;
  paymentExpired?: boolean;
  refundStatus?: "PENDING" | "APPROVED" | "REJECTED" | null;
  refundReason?: string | null;
  refundSolution?: "REFUND_MONEY" | "REPLACE_GOODS" | "VOUCHER" | null;
  refundAmount?: number | null;
  refundPhotoUrl?: string | null;
  deliveryProofPhotoUrl?: string | null;
  refundRequestedAt?: string | null;
  refundResolvedAt?: string | null;
  refundNote?: string | null;
  adminSupportRequested?: boolean | null;
  adminSupportRequestedAt?: string | null;
  items: ApiOrderItem[];
};

export const catalogService = {
  async getCategories(): Promise<ApiCategory[]> {
    const res = await api.get<ApiCategory[]>("/categories");
    return res.data;
  },

  async getProducts(params?: { category?: string; featured?: boolean }): Promise<ApiProduct[]> {
    const res = await api.get<ApiProduct[]>("/products", { params });
    return res.data;
  },

  async getProductById(id: string): Promise<ApiProduct> {
    const res = await api.get<ApiProduct>(`/products/${id}`);
    return res.data;
  },

  async getProductByBatch(batchCode: string): Promise<ApiProduct> {
    const res = await api.get<ApiProduct>(`/products/batch/${batchCode}`);
    return res.data;
  },

  async getVouchers(email?: string): Promise<ApiVoucher[]> {
    const res = await api.get<ApiVoucher[]>("/vouchers", {
      params: email ? { email } : undefined,
    });
    return res.data;
  },

  async getWalletVouchers(email?: string): Promise<ApiVoucher[]> {
    if (!email) return [];
    try {
      const res = await api.get<ApiVoucher[]>("/vouchers/wallet", {
        params: { email },
      });
      return res.data || [];
    } catch {
      return [];
    }
  },

  async saveVoucherToWallet(code: string, email?: string): Promise<ApiVoucher> {
    const res = await api.post<ApiVoucher>("/vouchers/save", {
      code,
      email,
    });
    return res.data;
  },

  async getUsedVouchers(email?: string): Promise<string[]> {
    const cleanEmail = (email || "").trim().toLowerCase();
    if (!cleanEmail) return [];
    const storageKey = `agritrace_used_vouchers_${cleanEmail}`;
    try {
      const res = await api.get<string[]>("/vouchers/used", { params: { email: cleanEmail } });
      const liveCodes = Array.isArray(res.data)
        ? Array.from(new Set(res.data.map((c) => c.trim().toUpperCase()).filter(Boolean)))
        : [];
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(storageKey, JSON.stringify(liveCodes));
        } catch {
          // ignore
        }
      }
      return liveCodes;
    } catch {
      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw) {
            const parsed = JSON.parse(raw) as string[];
            if (Array.isArray(parsed)) {
              return Array.from(new Set(parsed.map((c) => c.trim().toUpperCase()).filter(Boolean)));
            }
          }
        } catch {
          // ignore
        }
      }
      return [];
    }
  },

  markVoucherUsedLocal(email?: string, voucherString?: string) {
    const cleanEmail = (email || "").trim().toLowerCase();
    if (typeof window === "undefined" || !cleanEmail || !voucherString) return;
    try {
      const key = `agritrace_used_vouchers_${cleanEmail}`;
      const existing = JSON.parse(localStorage.getItem(key) || "[]") as string[];
      const set = new Set<string>(Array.isArray(existing) ? existing : []);
      voucherString
        .toUpperCase()
        .split(/[+,;]/)
        .forEach((part) => {
          let token = part.trim();
          const pIdx = token.indexOf("(");
          if (pIdx > 0) token = token.substring(0, pIdx).trim();
          if (token.length >= 3) set.add(token);
        });
      localStorage.setItem(key, JSON.stringify(Array.from(set)));
    } catch {
      // ignore
    }
  },

  unmarkVoucherUsedLocal(email?: string, voucherString?: string) {
    const cleanEmail = (email || "").trim().toLowerCase();
    if (typeof window === "undefined" || !cleanEmail || !voucherString) return;
    try {
      const key = `agritrace_used_vouchers_${cleanEmail}`;
      const existing = JSON.parse(localStorage.getItem(key) || "[]") as string[];
      const set = new Set<string>(Array.isArray(existing) ? existing : []);
      voucherString
        .toUpperCase()
        .split(/[+,;]/)
        .forEach((part) => {
          let token = part.trim();
          const pIdx = token.indexOf("(");
          if (pIdx > 0) token = token.substring(0, pIdx).trim();
          if (token.length >= 3) set.delete(token);
        });
      localStorage.setItem(key, JSON.stringify(Array.from(set)));
    } catch {
      // ignore
    }
  },

  async getVoucherEligibility(email?: string): Promise<VoucherEligibilitySummary> {
    if (!email) {
      return {
        userTier: "BRONZE",
        nonCancelledOrderCount: 0,
        firstOrderEligible: true,
        usedCodes: [],
      };
    }
    try {
      const res = await api.get<VoucherEligibilitySummary>("/vouchers/eligibility", {
        params: { email },
      });
      const liveCodes = Array.isArray(res.data?.usedCodes)
        ? Array.from(new Set(res.data.usedCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)))
        : [];
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(`agritrace_used_vouchers_${email.trim().toLowerCase()}`, JSON.stringify(liveCodes));
        } catch {
          // ignore
        }
      }
      return { ...res.data, usedCodes: liveCodes };
    } catch {
      return {
        userTier: "BRONZE",
        nonCancelledOrderCount: 0,
        firstOrderEligible: true,
        usedCodes: await this.getUsedVouchers(email),
      };
    }
  },

  async validateVoucher(params: {
    code: string;
    subtotal?: number;
    email?: string;
    certs?: string;
    eligibleSubtotal?: number;
  }): Promise<{
    valid: boolean;
    code: string;
    type?: "freeship" | "discount";
    discount?: number;
    maxDiscount?: number;
    minOrder?: number;
    message: string;
  }> {
    const res = await api.get("/vouchers/validate", { params });
    return res.data;
  },

  async getAllTraceability(): Promise<ApiTraceability[]> {
    const res = await api.get<ApiTraceability[]>("/traceability");
    return res.data;
  },

  async getTraceabilityByBatch(batchCode: string): Promise<ApiTraceability> {
    const res = await api.get<ApiTraceability>(`/traceability/${batchCode}`);
    return res.data;
  },

  async getOrders(email?: string): Promise<ApiOrder[]> {
    const res = await api.get<ApiOrder[]>("/orders", { params: email ? { email } : undefined });
    return res.data;
  },

  /** Khách chưa đăng nhập phải gửi kèm SĐT người nhận; chủ đơn/admin không cần. */
  async getOrderByCode(orderCode: string, phone?: string): Promise<ApiOrder | null> {
    try {
      const res = await api.get<ApiOrder>(`/orders/${encodeURIComponent(orderCode)}`, {
        params: phone ? { phone } : undefined,
      });
      return res.data ?? null;
    } catch {
      return null;
    }
  },

  async createOrder(data: {
    userEmail?: string;
    receiverName: string;
    receiverPhone: string;
    receiverAddress: string;
    deliverySlot?: string;
    deliveryNote?: string;
    paymentMethod?: string;
    voucherUsed?: string;
    subtotal: number;
    shippingFee: number;
    discount: number;
    total: number;
    pointsAwarded?: number;
    lotCode?: string;
    items: ApiOrderItem[];
  }): Promise<ApiOrder> {
    const res = await api.post<ApiOrder>("/orders", data);
    return res.data;
  },

  async cancelOrder(orderCode: string, reason?: string, phone?: string): Promise<ApiOrder> {
    const res = await api.patch<{ data?: ApiOrder } | ApiOrder>(`/orders/${encodeURIComponent(orderCode)}/cancel`, { reason, phone });
    const payload = res.data as { data?: ApiOrder };
    return payload?.data || (res.data as ApiOrder);
  },

  async updateOrderStatus(orderCode: string, status: string): Promise<ApiOrder> {
    const res = await api.patch<{ data?: ApiOrder } | ApiOrder>(`/orders/${encodeURIComponent(orderCode)}/status`, { status });
    const payload = res.data as { data?: ApiOrder };
    return payload?.data || (res.data as ApiOrder);
  },

  async reportTransfer(orderCode: string, note?: string): Promise<ApiOrder> {
    const res = await api.post<{ data?: ApiOrder } | ApiOrder>(`/orders/${encodeURIComponent(orderCode)}/report-transfer`, null, {
      params: note ? { note } : undefined,
    });
    const payload = res.data as { data?: ApiOrder };
    return payload?.data || (res.data as ApiOrder);
  },

  async rejectTransfer(orderCode: string, reason?: string): Promise<ApiOrder> {
    const res = await api.post<{ data?: ApiOrder } | ApiOrder>(`/orders/${encodeURIComponent(orderCode)}/reject-transfer`, null, {
      params: reason ? { reason } : undefined,
    });
    const payload = res.data as { data?: ApiOrder };
    return payload?.data || (res.data as ApiOrder);
  },

  async getOrderJourney(orderCode: string, phone?: string): Promise<OrderJourney | null> {
    try {
      const res = await api.get<{ data?: OrderJourney }>(`/orders/${encodeURIComponent(orderCode)}/journey`, {
        params: phone ? { phone } : undefined,
      });
      return res.data?.data ?? null;
    } catch {
      return null;
    }
  },
};

export type OrderJourney = {
  orderCode: string;
  orderStatus: string;
  lotCode?: string | null;
  farm?: {
    farmCode?: string | null;
    farmName: string;
    owner?: string | null;
    province?: string | null;
    address?: string | null;
    areaHectares?: number | null;
    certStandard?: string | null;
    verificationStatus?: string | null;
    rating?: number | null;
    certificates: Array<{
      certNumber: string;
      name: string;
      expiryDate?: string | null;
      status?: string | null;
    }>;
  } | null;
  warehouse?: {
    preparationStatus?: string | null;
    warehouseName?: string | null;
    warehouseLocation?: string | null;
    targetTempC?: number | null;
    latestSensorTempC?: number | null;
    latestSensorHumidity?: number | null;
    latestSensorRecordedAt?: string | null;
    lotSummaries: string[];
  } | null;
  distributor?: {
    shipmentCode?: string | null;
    status?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
    vehicleNumber?: string | null;
    origin?: string | null;
    destination?: string | null;
    temperatureC?: number | null;
    dispatchTime?: string | null;
    estimatedArrival?: string | null;
    actualArrival?: string | null;
    trackingEvents: Array<{
      location: string;
      temperatureC?: number | null;
      humidityPercent?: number | null;
      latitude?: number | null;
      longitude?: number | null;
      status?: string | null;
      note?: string | null;
      proofPhotoUrl?: string | null;
      eventTime?: string | null;
    }>;
    deliveryProofPhotoUrl?: string | null;
  } | null;
};
