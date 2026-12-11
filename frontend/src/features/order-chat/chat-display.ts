import type { ChatChannel, OrderMessage } from "@/services/order-chat.service";

export const ADMIN_SUPPORT_DISPLAY_NAME = "CSKH AgriTrace";
export const DISTRIBUTOR_COORDINATOR_DISPLAY_NAME = "Điều phối viên AgriTrace";

export type ChatViewerRole = "CUSTOMER" | "FARMER" | "DISTRIBUTOR" | "ADMIN";

function cleanOptional(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function resolveFarmBrandName(
  msgSenderName?: string | null,
  msgFarmName?: string | null,
  fallbackFarmName?: string | null
): string {
  return (
    cleanOptional(msgFarmName) ||
    cleanOptional(fallbackFarmName) ||
    cleanOptional(msgSenderName) ||
    "Nhà vườn AgriTrace"
  );
}

export function resolveDriverDisplayName(
  msgSenderName?: string | null,
  fallbackDriverName?: string | null
): string {
  const cleanLegacy = (value?: string | null) =>
    cleanOptional(value?.replace(/\s*\(Giao hàng\)\s*$/i, ""));
  return (
    cleanLegacy(fallbackDriverName) ||
    cleanLegacy(msgSenderName) ||
    "Tài xế giao nhận"
  );
}

/**
 * Formats chat message sender names from the viewer's perspective using real-world e-commerce rules:
 * - Own messages: "Bạn"
 * - Admin: platform support brand ("CSKH AgriTrace"), never leaking personal employee names
 * - Farmer: farm/shop brand name to customers, or "Nhà vườn · <shop>" to Admin
 * - Distributor: assigned driver name ("Tài xế · <driver>")
 * - Customer: customer's real name ("Khách hàng · <name>")
 */
export function formatOrderMessageSender(
  message: Pick<OrderMessage, "senderRole" | "senderName" | "farmName">,
  viewerRole: ChatViewerRole,
  context?: {
    farmName?: string | null;
    driverName?: string | null;
    customerName?: string | null;
  }
): string {
  const role = (message.senderRole || "").toUpperCase();
  if (role === viewerRole) {
    return viewerRole === "ADMIN" ? "Bạn · CSKH" : "Bạn";
  }
  if (role === "ADMIN") {
    return ADMIN_SUPPORT_DISPLAY_NAME;
  }
  if (role === "FARMER") {
    const farmBrand = resolveFarmBrandName(
      message.senderName,
      message.farmName,
      context?.farmName
    );
    return viewerRole === "ADMIN" ? `Nhà vườn · ${farmBrand}` : farmBrand;
  }
  if (role === "DISTRIBUTOR") {
    const driver = resolveDriverDisplayName(message.senderName, context?.driverName);
    return viewerRole === "ADMIN" ? `Giao hàng · ${driver}` : `Tài xế · ${driver}`;
  }
  const customer =
    cleanOptional(message.senderName) || cleanOptional(context?.customerName) || "Khách hàng";
  return `Khách hàng · ${customer}`;
}

export function formatTypingPartnerName(
  typingSenderName: string | undefined,
  channel: ChatChannel,
  viewerRole: ChatViewerRole,
  context?: {
    farmName?: string | null;
    driverName?: string | null;
    customerName?: string | null;
  }
): string {
  if (channel === "ADMIN" || channel === "ADMIN_FARMER" || channel === "ADMIN_DELIVERY") {
    if (viewerRole !== "ADMIN") {
      return ADMIN_SUPPORT_DISPLAY_NAME;
    }
    if (channel === "ADMIN_FARMER") {
      return resolveFarmBrandName(typingSenderName, undefined, context?.farmName);
    }
    if (channel === "ADMIN_DELIVERY") {
      return `Tài xế ${resolveDriverDisplayName(typingSenderName, context?.driverName)}`;
    }
    return cleanOptional(typingSenderName) || cleanOptional(context?.customerName) || "Khách hàng";
  }
  if (channel === "DELIVERY") {
    if (viewerRole === "CUSTOMER") {
      return `Tài xế ${resolveDriverDisplayName(typingSenderName, context?.driverName)}`;
    }
    return cleanOptional(typingSenderName) || cleanOptional(context?.customerName) || "Khách hàng";
  }
  // SHOP channel
  if (viewerRole === "CUSTOMER") {
    return resolveFarmBrandName(typingSenderName, undefined, context?.farmName);
  }
  return cleanOptional(typingSenderName) || cleanOptional(context?.customerName) || "Khách hàng";
}
