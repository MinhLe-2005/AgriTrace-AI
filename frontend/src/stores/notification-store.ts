import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAuthStore } from "./auth-store";
import type { ApiOrder, ApiVoucher } from "@/services/catalog.service";
import type { VerificationRequest } from "@/types/verification";

export type NotificationType = "order" | "voucher" | "promo" | "season" | "system";

export type NotificationItem = {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  createdAt: string;
  read: boolean;
  link?: string;
  badge?: string;
};

type NotificationStore = {
  activeOwnerId: string;
  notificationsByOwner: Record<string, NotificationItem[]>;
  readIdsByOwner: Record<string, string[]>;
  dismissedIdsByOwner: Record<string, string[]>;
  notifications: NotificationItem[];
  readIds: string[];
  dismissedIds: string[];
  syncUser: (ownerId?: string | null) => void;
  addNotification: (item: {
    id?: string;
    title: string;
    message: string;
    type: NotificationType;
    createdAt?: string;
    link?: string;
    badge?: string;
  }) => void;
  syncFromLiveSystem: (params: {
    orders?: ApiOrder[];
    vouchers?: ApiVoucher[];
    verification?: VerificationRequest | null;
  }) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  deleteNotification: (id: string) => void;
};

function resolveCurrentOwnerId(): string {
  if (typeof window === "undefined") return "guest";
  try {
    const user = useAuthStore.getState().user;
    if (user?.id) return `user:${user.id}`;
    if (user?.email) return `email:${user.email.toLowerCase()}`;
  } catch {
    // ignore
  }
  return "guest";
}

export const useNotificationStore = create<NotificationStore>()(
  persist(
    (set, get) => ({
      activeOwnerId: "guest",
      notificationsByOwner: {},
      readIdsByOwner: {},
      dismissedIdsByOwner: {},
      notifications: [],
      readIds: [],
      dismissedIds: [],

      syncUser: (explicitOwnerId) => {
        const ownerId = explicitOwnerId || resolveCurrentOwnerId();
        const state = get();
        const nextNotifs = ownerId === "guest" ? [] : state.notificationsByOwner[ownerId] || [];
        const nextRead = ownerId === "guest" ? [] : state.readIdsByOwner[ownerId] || [];
        const nextDismissed = ownerId === "guest" ? [] : state.dismissedIdsByOwner[ownerId] || [];
        set({
          activeOwnerId: ownerId,
          notifications: nextNotifs,
          readIds: nextRead,
          dismissedIds: nextDismissed,
        });
      },

      addNotification: (item) =>
        set((state) => {
          const ownerId = resolveCurrentOwnerId();
          const baseList =
            state.activeOwnerId === ownerId
              ? state.notifications
              : state.notificationsByOwner[ownerId] || [];
          const baseRead =
            state.activeOwnerId === ownerId
              ? state.readIds
              : state.readIdsByOwner[ownerId] || [];
          const newId = item.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const filtered = baseList.filter((n) => n.id !== newId);
          const readIdsSet = new Set(baseRead || []);
          const isRead = readIdsSet.has(newId);
          const newNotif: NotificationItem = {
            id: newId,
            title: item.title,
            message: item.message,
            type: item.type,
            createdAt: item.createdAt || "Vừa xong",
            read: isRead,
            link: item.link,
            badge: item.badge,
          };
          const nextNotifs = [newNotif, ...filtered];
          return {
            activeOwnerId: ownerId,
            notifications: nextNotifs,
            readIds: Array.from(readIdsSet),
            notificationsByOwner: { ...state.notificationsByOwner, [ownerId]: nextNotifs },
          };
        }),

      syncFromLiveSystem: ({ orders, vouchers, verification }) =>
        set((state) => {
          const ownerId = resolveCurrentOwnerId();
          if (ownerId === "guest") {
            return {
              activeOwnerId: "guest",
              notifications: [],
              readIds: [],
              dismissedIds: [],
            };
          }

          const baseList =
            state.activeOwnerId === ownerId
              ? state.notifications
              : state.notificationsByOwner[ownerId] || [];
          const baseRead =
            state.activeOwnerId === ownerId
              ? state.readIds
              : state.readIdsByOwner[ownerId] || [];
          const baseDismissed =
            state.activeOwnerId === ownerId
              ? state.dismissedIds
              : state.dismissedIdsByOwner[ownerId] || [];

          const readIdsSet = new Set(baseRead || []);
          const dismissedIdsSet = new Set(baseDismissed || []);

          const activeVerifyNotifId = verification
            ? `notif-verify-${verification.id}-${verification.status}`
            : null;
          const activeOrderNotifIds = new Set(
            (orders || []).slice(0, 8).map((ord) => `notif-order-${ord.orderCode || `DH-${ord.id}`}`)
          );

          // Prune stale verification/order notifications belonging to prior statuses or old accounts
          const currentList = (baseList || []).filter(
            (n) =>
              n.id !== "notif-season-pricing" &&
              !n.title.includes("QĐ #88") &&
              !n.title.includes("Quyết định") &&
              !dismissedIdsSet.has(n.id) &&
              (!n.id.startsWith("notif-verify-") || n.id === activeVerifyNotifId) &&
              (!n.id.startsWith("notif-order-") || activeOrderNotifIds.has(n.id))
          );

          currentList.forEach((n) => {
            if (n.read) readIdsSet.add(n.id);
          });

          const newItems: NotificationItem[] = [];

          // 1. Sync live orders for current account
          if (orders && orders.length > 0) {
            orders.slice(0, 5).forEach((ord) => {
              const code = ord.orderCode || `DH-${ord.id}`;
              const notifId = `notif-order-${code}`;
              if (dismissedIdsSet.has(notifId)) return;

              const existing = currentList.find((n) => n.id === notifId);
              if (!existing) {
                let title = `📦 Đơn hàng #${code} đã được tiếp nhận`;
                let message = `Đơn hàng gồm ${ord.items?.length || 1} món nông sản đang được xử lý tại kho lạnh. Bấm để xem chi tiết!`;
                let badge = "Đã đặt";
                if (ord.status === "SHIPPING") {
                  title = `🚚 Đơn hàng #${code} đang giao xe lạnh`;
                  message = `Nông sản đang trên tuyến xe lạnh 2°C – 5°C. Bấm để theo dõi lộ trình và định vị tài xế!`;
                  badge = "Đang giao";
                } else if (ord.status === "PENDING_PAYMENT") {
                  title = `⏳ Đơn hàng #${code} chờ thanh toán VietQR`;
                  message = `Kho lạnh đang giữ đơn hàng trong 30 phút. Vui lòng quét mã VietQR để kho xuất hàng!`;
                  badge = "Chờ chuyển khoản";
                } else if (ord.status === "DELIVERED" || ord.status === "COMPLETED") {
                  title = `✅ Đơn hàng #${code} đã giao thành công`;
                  message = `Nông sản tươi sạch đã được giao an toàn. Chúc bạn và gia đình có bữa ăn ngon lành!`;
                  badge = "Đã nhận";
                }

                const isRead = readIdsSet.has(notifId);
                newItems.push({
                  id: notifId,
                  title,
                  message,
                  type: "order",
                  createdAt: "Gần đây",
                  read: isRead,
                  link: `/dashboard/customer?tab=orders&order=${code}`,
                  badge,
                });
              }
            });
          }

          // 2. Sync live vouchers created by Admin
          if (vouchers && vouchers.length > 0) {
            vouchers
              .filter((v) => v.active)
              .slice(0, 3)
              .forEach((v) => {
                const notifId = `notif-voucher-${v.code}`;
                if (dismissedIdsSet.has(notifId)) return;

                const existing = currentList.find((n) => n.id === notifId);
                if (!existing) {
                  const discountText = v.discount.toLowerCase().startsWith("giảm")
                    ? v.discount
                    : `Giảm ${v.discount}`;
                  const minOrderText = v.minOrder.toLowerCase().startsWith("đơn từ")
                    ? v.minOrder
                    : `đơn từ ${v.minOrder}`;
                  const expText = v.exp.replace(/^HSD:\s*/i, "");
                  const isRead = readIdsSet.has(notifId);
                  newItems.push({
                    id: notifId,
                    title: `🎟️ Voucher Mới: ${v.code} (${v.badge || "Ưu đãi"})`,
                    message: `${discountText} cho ${minOrderText}. HSD: ${expText}. Bấm để nhận và áp dụng!`,
                    type: "voucher",
                    createdAt: "Mới cập nhật",
                    read: isRead,
                    link: `/vouchers`,
                    badge: v.badge || "Voucher",
                  });
                }
              });
          }

          // 3. Sync partner verification status for current account
          if (verification && activeVerifyNotifId) {
            if (!dismissedIdsSet.has(activeVerifyNotifId)) {
              const existing = currentList.find((n) => n.id === activeVerifyNotifId);
              if (!existing) {
                const roleTitle =
                  verification.type === "FARMER"
                    ? "Nông dân"
                    : verification.type === "WAREHOUSE"
                    ? "Kho lạnh"
                    : "Vận chuyển";
                let title = `📋 Hồ sơ đối tác ${roleTitle}: Đang chờ duyệt`;
                let message = `Hồ sơ ${roleTitle} (${verification.organizationName}) đang được Ban Quản Trị xem xét. Bấm để xem chi tiết.`;
                let badge = "Chờ duyệt";
                if (verification.status === "APPROVED") {
                  title = `🎉 Chúc mừng! Hồ sơ đối tác ${roleTitle} đã được phê duyệt!`;
                  message = `Bạn đã có quyền truy cập Cổng Quản Trị Vận Hành. Bấm để bắt đầu!`;
                  badge = "Đã duyệt";
                } else if (verification.status === "CHANGES_REQUESTED") {
                  title = `⚠️ Hồ sơ đối tác ${roleTitle}: Cần bổ sung tài liệu`;
                  message = `${verification.decisionReason || "Vui lòng cập nhật lại hồ sơ năng lực."} Bấm để hoàn thiện.`;
                  badge = "Cần bổ sung";
                } else if (verification.status === "REJECTED") {
                  title = `❌ Hồ sơ đối tác ${roleTitle}: Chưa đạt yêu cầu`;
                  message = `${verification.decisionReason || "Hồ sơ chưa được phê duyệt. Bạn có thể chỉnh sửa và nộp lại."} Bấm để xem chi tiết.`;
                  badge = "Chưa duyệt";
                }
                const isRead = readIdsSet.has(activeVerifyNotifId);
                newItems.push({
                  id: activeVerifyNotifId,
                  title,
                  message,
                  type: "system",
                  createdAt: "Mới nhất",
                  read: isRead,
                  link: `/dashboard`,
                  badge,
                });
              }
            }
          }

          const combined = newItems.length === 0 ? currentList : [...newItems, ...currentList];
          const nextReadArr = Array.from(readIdsSet);
          return {
            activeOwnerId: ownerId,
            readIds: nextReadArr,
            dismissedIds: baseDismissed,
            notifications: combined,
            notificationsByOwner: { ...state.notificationsByOwner, [ownerId]: combined },
            readIdsByOwner: { ...state.readIdsByOwner, [ownerId]: nextReadArr },
          };
        }),

      markAsRead: (id) =>
        set((state) => {
          const ownerId = resolveCurrentOwnerId();
          const readIdsSet = new Set(state.readIds || []);
          readIdsSet.add(id);
          const nextReadArr = Array.from(readIdsSet);
          const nextNotifs = state.notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
          return {
            readIds: nextReadArr,
            notifications: nextNotifs,
            readIdsByOwner: { ...state.readIdsByOwner, [ownerId]: nextReadArr },
            notificationsByOwner: { ...state.notificationsByOwner, [ownerId]: nextNotifs },
          };
        }),

      markAllAsRead: () =>
        set((state) => {
          const ownerId = resolveCurrentOwnerId();
          const readIdsSet = new Set(state.readIds || []);
          state.notifications.forEach((n) => readIdsSet.add(n.id));
          const nextReadArr = Array.from(readIdsSet);
          const nextNotifs = state.notifications.map((n) => ({ ...n, read: true }));
          return {
            readIds: nextReadArr,
            notifications: nextNotifs,
            readIdsByOwner: { ...state.readIdsByOwner, [ownerId]: nextReadArr },
            notificationsByOwner: { ...state.notificationsByOwner, [ownerId]: nextNotifs },
          };
        }),

      deleteNotification: (id) =>
        set((state) => {
          const ownerId = resolveCurrentOwnerId();
          const dismissedIdsSet = new Set(state.dismissedIds || []);
          dismissedIdsSet.add(id);
          const nextDismissedArr = Array.from(dismissedIdsSet);
          const nextNotifs = state.notifications.filter((n) => n.id !== id);
          return {
            dismissedIds: nextDismissedArr,
            notifications: nextNotifs,
            dismissedIdsByOwner: { ...state.dismissedIdsByOwner, [ownerId]: nextDismissedArr },
            notificationsByOwner: { ...state.notificationsByOwner, [ownerId]: nextNotifs },
          };
        }),
    }),
    {
      name: "agritrace-notifications-v9",
    }
  )
);
