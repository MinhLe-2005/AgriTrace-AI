import { create } from "zustand";
import { persist } from "zustand/middleware";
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
  notifications: NotificationItem[];
  readIds: string[];
  dismissedIds: string[];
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

const initialNotifications: NotificationItem[] = [];

export const useNotificationStore = create<NotificationStore>()(
  persist(
    (set) => ({
      notifications: initialNotifications,
      readIds: [],
      dismissedIds: [],
      addNotification: (item) =>
        set((state) => {
          const newId = item.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const filtered = state.notifications.filter((n) => n.id !== newId);
          const readIdsSet = new Set(state.readIds || []);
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
          return {
            notifications: [newNotif, ...filtered],
          };
        }),
      syncFromLiveSystem: ({ orders, vouchers, verification }) =>
        set((state) => {
          const readIdsSet = new Set(state.readIds || []);
          const dismissedIdsSet = new Set(state.dismissedIds || []);

          // Filter out legacy items and dismissed ones
          const currentList = (state.notifications || []).filter(
            (n) =>
              n.id !== "notif-season-pricing" &&
              !n.title.includes("QĐ #88") &&
              !n.title.includes("Quyết định") &&
              !dismissedIdsSet.has(n.id)
          );

          // Seed readIdsSet with any existing items that are already read
          currentList.forEach((n) => {
            if (n.read) readIdsSet.add(n.id);
          });

          const newItems: NotificationItem[] = [];

          // 1. Sync live orders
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

          // 3. Sync partner verification status
          if (verification) {
            const notifId = `notif-verify-${verification.id}-${verification.status}`;
            if (!dismissedIdsSet.has(notifId)) {
              const existing = currentList.find((n) => n.id === notifId);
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
                const isRead = readIdsSet.has(notifId);
                newItems.push({
                  id: notifId,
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
          return {
            readIds: Array.from(readIdsSet),
            notifications: combined,
          };
        }),
      markAsRead: (id) =>
        set((state) => {
          const readIdsSet = new Set(state.readIds || []);
          readIdsSet.add(id);
          return {
            readIds: Array.from(readIdsSet),
            notifications: state.notifications.map((n) =>
              n.id === id ? { ...n, read: true } : n
            ),
          };
        }),
      markAllAsRead: () =>
        set((state) => {
          const readIdsSet = new Set(state.readIds || []);
          state.notifications.forEach((n) => readIdsSet.add(n.id));
          return {
            readIds: Array.from(readIdsSet),
            notifications: state.notifications.map((n) => ({ ...n, read: true })),
          };
        }),
      deleteNotification: (id) =>
        set((state) => {
          const dismissedIdsSet = new Set(state.dismissedIds || []);
          dismissedIdsSet.add(id);
          return {
            dismissedIds: Array.from(dismissedIdsSet),
            notifications: state.notifications.filter((n) => n.id !== id),
          };
        }),
    }),
    {
      name: "agritrace-notifications-v8",
    }
  )
);
