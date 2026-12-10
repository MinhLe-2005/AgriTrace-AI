import type { PaymentLinkResponse } from "@/services/payment.service";

export const DIRECT_BANK_PAYMENT_LINK_ID = "BANK-TRANSFER";
export const PAYMENT_HOLD_SECONDS = 30 * 60;

export const DIRECT_BANK_ACCOUNT = {
  bin: "970422",
  bankName: "MB Bank (Ngân hàng Quân Đội)",
  accountNumber: "0988776655",
  accountName: "CONG TY AGRITRACE AI",
} as const;

/** Remaining seconds in the 30-minute QR / payment hold window. */
export function computePaymentRemainingSeconds(
  createdAt?: string | null,
  expiredAtEpochSec?: number | null
): number {
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof expiredAtEpochSec === "number" && Number.isFinite(expiredAtEpochSec) && expiredAtEpochSec > 0) {
    return Math.max(0, Math.floor(expiredAtEpochSec) - nowSec);
  }
  if (createdAt) {
    const createdMs = new Date(createdAt).getTime();
    if (!Number.isNaN(createdMs)) {
      return Math.max(0, Math.floor(createdMs / 1000) + PAYMENT_HOLD_SECONDS - nowSec);
    }
  }
  return PAYMENT_HOLD_SECONDS;
}

/** Format hold countdown seconds as MM:SS. */
export function formatPaymentHoldClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Build VietQR and bank account details for direct bank transfer orders (`BANK`). */
export function buildDirectBankTransferData(
  orderCode: string,
  amount: number,
  createdAt?: string | null
): PaymentLinkResponse {
  const safeAmount = Math.max(0, Math.round(amount || 0));
  const description = `AGRITRACE ${orderCode}`;
  const qrCode =
    `https://img.vietqr.io/image/${DIRECT_BANK_ACCOUNT.bin}-${DIRECT_BANK_ACCOUNT.accountNumber}-compact2.png` +
    `?amount=${safeAmount}` +
    `&addInfo=${encodeURIComponent(description)}` +
    `&accountName=${encodeURIComponent(DIRECT_BANK_ACCOUNT.accountName)}`;

  const createdMs = createdAt ? new Date(createdAt).getTime() : Number.NaN;
  const baseSec = !Number.isNaN(createdMs) ? Math.floor(createdMs / 1000) : Math.floor(Date.now() / 1000);

  return {
    orderCode,
    amount: safeAmount,
    checkoutUrl: "",
    qrCode,
    paymentLinkId: DIRECT_BANK_PAYMENT_LINK_ID,
    status: "PENDING_PAYMENT",
    bin: DIRECT_BANK_ACCOUNT.bin,
    accountNumber: DIRECT_BANK_ACCOUNT.accountNumber,
    accountName: DIRECT_BANK_ACCOUNT.accountName,
    bankName: DIRECT_BANK_ACCOUNT.bankName,
    description,
    expiredAt: baseSec + PAYMENT_HOLD_SECONDS,
  };
}

export function isDirectBankTransferData(data: PaymentLinkResponse | null | undefined): boolean {
  return data?.paymentLinkId === DIRECT_BANK_PAYMENT_LINK_ID;
}
