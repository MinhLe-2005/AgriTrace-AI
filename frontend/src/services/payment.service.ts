import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";

export type PaymentLinkResponse = {
  orderCode: string;
  amount: number;
  checkoutUrl: string;
  qrCode?: string;
  paymentLinkId: string;
  status: string;
  accountNumber?: string;
  accountName?: string;
  bankName?: string;
  bin?: string;
  description: string;
  expiredAt?: number;
};

type ApiPayload<T> = ApiResponse<T> | T;

function payload<T>(value: ApiPayload<T>): T {
  return unpack(value);
}

function receiverPhone(orderCode: string) {
  return typeof window === "undefined" ? undefined
    : window.sessionStorage.getItem(`agri-order-phone:${orderCode}`) ?? undefined;
}

export const paymentService = {
  async createPayOSPaymentLink(orderCode: string, returnUrl?: string, cancelUrl?: string): Promise<PaymentLinkResponse> {
    const { data } = await api.post<ApiPayload<PaymentLinkResponse>>("/payment/payos/create-payment-link", {
      orderCode,
      phone: receiverPhone(orderCode),
      returnUrl,
      cancelUrl,
    });
    return payload(data);
  },

  async checkPaymentStatus(orderCode: string): Promise<{ orderCode: string; status: string }> {
    const { data } = await api.get<ApiPayload<{ orderCode: string; status: string }>>(
      `/payment/payos/check-status/${encodeURIComponent(orderCode)}`,
      { params: { phone: receiverPhone(orderCode) } }
    );
    return payload(data);
  },
};
