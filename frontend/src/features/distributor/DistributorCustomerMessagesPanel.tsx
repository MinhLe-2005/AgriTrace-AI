"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExternalLink, MessageSquare, RefreshCw, Search, Truck } from "lucide-react";
import { orderChatService, type ConversationSummary, type OrderMessage } from "@/services/order-chat.service";
import { DeliveryCustomerChatPanel } from "@/features/distributor/DeliveryCustomerChatPanel";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";
import { cn } from "@/utils/cn";

export function DistributorCustomerMessagesPanel({
  initialOrderCode,
  onUnreadCountChange,
}: {
  initialOrderCode?: string;
  onUnreadCountChange?: (count: number) => void;
}) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedOrderCode, setSelectedOrderCode] = useState<string | null>(
    initialOrderCode ? initialOrderCode.replace(/^#/, "").trim().toUpperCase() : null
  );
  const [searchQ, setSearchQ] = useState("");
  const [filterType, setFilterType] = useState<"ALL" | "UNREAD">("ALL");
  const [loading, setLoading] = useState(true);

  const loadInbox = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const list = await orderChatService.getInbox({
        viewerRole: "DISTRIBUTOR",
        channel: "DELIVERY",
      });
      setConversations(list);
      const unreadTotal = list.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
      onUnreadCountChange?.(unreadTotal);
      if (list.length > 0) {
        setSelectedOrderCode((curr) =>
          curr && list.some((c) => c.orderCode === curr) ? curr : list[0].orderCode
        );
      } else {
        setSelectedOrderCode(null);
      }
    } catch {
      // ignore
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadInbox(false);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadInbox(true);
      }
    }, 4000);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelectConversation(code: string) {
    setSelectedOrderCode(code);
    setConversations((prev) => {
      const next = prev.map((c) => (c.orderCode === code ? { ...c, unreadCount: 0 } : c));
      onUnreadCountChange?.(next.reduce((acc, c) => acc + (c.unreadCount || 0), 0));
      return next;
    });
    void orderChatService.markAsRead(code, { channel: "DELIVERY", viewerRole: "DISTRIBUTOR" });
  }

  function handleMessageSent(msg: OrderMessage) {
    setConversations((prev) =>
      prev.map((c) =>
        c.orderCode.toUpperCase() === msg.orderCode.toUpperCase()
          ? {
              ...c,
              lastMessage: msg.message,
              lastMessageTime: msg.createdAt,
              messageCount: (c.messageCount || 0) + 1,
            }
          : c
      )
    );
  }

  const totalUnread = conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
  const filteredConvs = conversations.filter((c) => {
    if (filterType === "UNREAD" && !(c.unreadCount && c.unreadCount > 0)) {
      return false;
    }
    if (!searchQ.trim()) return true;
    const q = searchQ.trim().toLowerCase();
    return (
      c.orderCode.toLowerCase().includes(q) ||
      c.customerName.toLowerCase().includes(q) ||
      (c.customerPhone || "").includes(q) ||
      c.productSummary.toLowerCase().includes(q)
    );
  });

  const activeConv = conversations.find((c) => c.orderCode === selectedOrderCode) || null;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(20rem,0.85fr)_minmax(0,1.15fr)]">
      {/* Left: Customer Order Conversation List */}
      <section className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-xs flex flex-col max-h-[680px]">
        <div className="p-4 border-b border-gray-100 space-y-3 bg-[#FBF9F5]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-gray-900">Hội thoại với Khách hàng</h2>
              {totalUnread > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {totalUnread} mới
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadInbox(false)}
              className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-blue-700 cursor-pointer transition-colors"
              title="Làm mới danh sách"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>

          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Tìm mã đơn (#AGRI...), tên khách, SĐT..."
              className="w-full h-9 pl-8 pr-3 rounded-xl border border-gray-200 bg-white text-xs outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setFilterType("ALL")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-colors cursor-pointer",
                filterType === "ALL" ? "bg-blue-700 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              )}
            >
              Tất cả ({conversations.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType("UNREAD")}
              className={cn(
                "px-2.5 py-1 rounded-lg transition-colors cursor-pointer",
                filterType === "UNREAD" ? "bg-blue-700 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              )}
            >
              Chưa đọc{totalUnread > 0 ? ` (${totalUnread})` : ""}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
          {loading && conversations.length === 0 ? (
            <div className="p-4">
              <LoadingSkeleton rows={4} />
            </div>
          ) : filteredConvs.length === 0 ? (
            <div className="p-8 text-center text-xs text-gray-400 space-y-1">
              <p className="font-semibold text-gray-600">Chưa có đơn hàng nào cần trao đổi</p>
              <p className="text-[11px]">Khi có đơn hàng giao nhận hoặc khách hàng nhắn tin, danh sách sẽ hiện tại đây.</p>
            </div>
          ) : (
            filteredConvs.map((conv) => {
              const isSelected = conv.orderCode === selectedOrderCode;
              const unread = (conv.unreadCount || 0) > 0;
              return (
                <button
                  key={conv.orderCode}
                  type="button"
                  onClick={() => handleSelectConversation(conv.orderCode)}
                  className={cn(
                    "w-full text-left p-3.5 transition-colors flex items-start gap-3 cursor-pointer border-l-3",
                    isSelected
                      ? "bg-blue-50/70 border-blue-700"
                      : unread
                      ? "bg-blue-50/25 border-blue-400 hover:bg-gray-50"
                      : "border-transparent hover:bg-gray-50"
                  )}
                >
                  <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold text-xs shrink-0">
                    {(conv.customerName || "K").charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-gray-900 truncate">{conv.customerName}</span>
                      <span className="text-[10px] text-gray-400 shrink-0">
                        {conv.lastMessageTime
                          ? new Date(conv.lastMessageTime).toLocaleTimeString("vi-VN", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 font-mono text-[10px] font-semibold">
                        #{conv.orderCode}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                        {conv.orderStatus}
                      </span>
                      {unread && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 truncate">
                      {conv.lastMessage || conv.productSummary}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right: Direct 2-way Customer Chat */}
      <section className="min-w-0 space-y-2.5">
        {activeConv ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/50 px-3.5 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Truck size={14} className="text-blue-700 shrink-0" />
                <span className="truncate font-semibold text-blue-950">
                  Đơn <span className="font-mono">#{activeConv.orderCode}</span> · {activeConv.customerName}
                  {activeConv.customerPhone ? ` (${activeConv.customerPhone})` : ""}
                </span>
              </div>
              <Link
                href={`/dashboard/distributor/orders/${encodeURIComponent(activeConv.orderCode)}`}
                className="inline-flex shrink-0 items-center gap-1 font-bold text-blue-800 hover:underline"
              >
                Mở chi tiết đơn <ExternalLink size={12} />
              </Link>
            </div>
            <DeliveryCustomerChatPanel
              key={activeConv.orderCode}
              orderCode={activeConv.orderCode}
              receiverName={activeConv.customerName}
              driverName={activeConv.driverName ?? undefined}
              onMessageSent={handleMessageSent}
            />
          </>
        ) : (
          <EmptyState
            title="Chọn đơn hàng để nhắn tin với khách"
            description="Danh sách bên trái hiển thị các đơn hàng giao nhận của bạn. Chọn một đơn để trao đổi trực tiếp 2 chiều với khách hàng."
            action={<MessageSquare className="text-blue-700" size={24} />}
          />
        )}
      </section>
    </div>
  );
}
