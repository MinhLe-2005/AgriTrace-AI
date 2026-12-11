export const PAYMENT_HOLD_SECONDS = 30 * 60;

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
