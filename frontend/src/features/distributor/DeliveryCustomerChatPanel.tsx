"use client";

import { useEffect, useRef, useState } from "react";
import { Flag, Headset, MessageSquare, Send } from "lucide-react";
import { orderChatService, type OrderMessage } from "@/services/order-chat.service";
import { useOrderChatSocket } from "@/features/order-chat/useOrderChatSocket";
import { ReportChatModal, type ReportChatMode } from "@/features/order-chat/ReportChatModal";
import {
  formatOrderMessageSender,
  formatTypingPartnerName,
  resolveDriverDisplayName,
} from "@/features/order-chat/chat-display";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";
import { getApiErrorMessage } from "@/lib/api";

interface DeliveryCustomerChatPanelProps {
  orderCode: string;
  receiverName?: string;
  driverName?: string;
  onMessageSent?: (msg: OrderMessage) => void;
}

/** Direct real-time chat between Distributor/Driver and Customer on the DELIVERY channel, plus private escalation to Admin. */
export function DeliveryCustomerChatPanel({
  orderCode,
  receiverName,
  driverName,
  onMessageSent,
}: DeliveryCustomerChatPanelProps) {
  const user = useAuthStore((s) => s.user);
  const senderDisplay = resolveDriverDisplayName(user?.name, driverName);
  const [activeChannel, setActiveChannel] = useState<"DELIVERY" | "ADMIN_DELIVERY">("DELIVERY");
  const [adminThreadActive, setAdminThreadActive] = useState(false);
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [reportModal, setReportModal] = useState<{
    open: boolean;
    mode: ReportChatMode;
    message: OrderMessage | null;
  }>({ open: false, mode: "REPORT", message: null });
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadMessages = (targetChannel: "DELIVERY" | "ADMIN_DELIVERY" = activeChannel) => {
    if (!orderCode) return;
    orderChatService
      .getMessages(orderCode, { channel: targetChannel, viewerRole: "DISTRIBUTOR" })
      .then((list) => setMessages(list || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadMessages(activeChannel);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        orderChatService
          .getMessages(orderCode, { channel: activeChannel, viewerRole: "DISTRIBUTOR" })
          .then((list) => {
            setMessages((prev) => {
              if (
                prev.length === list.length &&
                (prev.length === 0 || prev[prev.length - 1]?.id === list[list.length - 1]?.id)
              ) {
                return prev;
              }
              return list;
            });
          })
          .catch(() => {});
      }
    }, 3500);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderCode, activeChannel]);

  useEffect(() => {
    if (!orderCode) return;
    orderChatService
      .getMessages(orderCode, { channel: "ADMIN_DELIVERY", viewerRole: "DISTRIBUTOR" })
      .then((list) => {
        if (list && list.length > 0) setAdminThreadActive(true);
      })
      .catch(() => {});
  }, [orderCode]);

  const { connected, typingUser, sendTyping } = useOrderChatSocket({
    orderCode,
    channel: activeChannel,
    currentUserRole: "DISTRIBUTOR",
    currentUserName: senderDisplay,
    onMessageReceived: (incoming) => {
      setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
    },
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const isAdminChannel = activeChannel === "ADMIN_DELIVERY";
  const hasAdminThread = adminThreadActive || isAdminChannel;

  async function handleSend(preset?: string) {
    const text = (preset ?? input).trim();
    if (!text || sending) return;
    sendTyping(false);
    setSending(true);
    try {
      const sent = await orderChatService.sendMessage(orderCode, {
        senderRole: "DISTRIBUTOR",
        senderName: senderDisplay,
        senderEmail: user?.email,
        channel: activeChannel,
        message: text,
      });
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      onMessageSent?.(sent);
      if (!preset) setInput("");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể gửi tin nhắn."));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <section className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-gray-100 bg-blue-50/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare size={16} className="text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-gray-900 truncate">
                {isAdminChannel
                  ? "Kênh riêng Giao hàng ↔ Quản trị viên (Admin)"
                  : `Nhắn tin riêng với Khách hàng ${receiverName ? `(${receiverName})` : ""}`}
              </h2>
              <p className="text-[11px] text-gray-500">
                {isAdminChannel
                  ? `Riêng tư Giao hàng & Admin · Đơn #${orderCode}`
                  : `Trao đổi trực tiếp với Khách hàng · Đơn #${orderCode}`} · {connected ? "Trực tuyến" : "Đang kết nối"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {!isAdminChannel && (
              <button
                type="button"
                onClick={() => setReportModal({ open: true, mode: "REPORT", message: null })}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="Báo cáo đoạn chat với khách gửi qua Admin"
              >
                <Flag size={11} />
                <span>Báo cáo chat</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                hasAdminThread
                  ? setActiveChannel("ADMIN_DELIVERY")
                  : setReportModal({ open: true, mode: "CONTACT", message: null })
              }
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                isAdminChannel
                  ? "bg-rose-700 text-white border-rose-700"
                  : "bg-white hover:bg-gray-100 text-gray-800 border-gray-200"
              }`}
            >
              <Headset size={11} />
              <span>{hasAdminThread ? "Kênh Admin" : "Liên hệ Admin"}</span>
            </button>

            {hasAdminThread && (
              <div className="inline-flex p-0.5 rounded-lg bg-gray-200/70 text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveChannel("DELIVERY")}
                  className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                    activeChannel === "DELIVERY" ? "bg-white text-blue-800 shadow-2xs" : "text-gray-600"
                  }`}
                >
                  Khách hàng
                </button>
                <button
                  type="button"
                  onClick={() => setActiveChannel("ADMIN_DELIVERY")}
                  className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                    activeChannel === "ADMIN_DELIVERY" ? "bg-white text-rose-800 shadow-2xs" : "text-gray-600"
                  }`}
                >
                  Admin
                </button>
              </div>
            )}
          </div>
        </div>

        <div ref={scrollRef} className="max-h-72 overflow-y-auto p-4 space-y-2.5 bg-stone-50/50 text-xs">
          {messages.length === 0 ? (
            <p className="text-center text-gray-400 py-6">
              {isAdminChannel
                ? `Chưa có tin nhắn với Admin cho đơn #${orderCode}.`
                : `Chưa có tin nhắn với khách hàng cho đơn #${orderCode}.`}
            </p>
          ) : (
            messages.map((m) => {
              const isDistributor = m.senderRole === "DISTRIBUTOR";
              const isNotice = m.messageType === "CHAT_REPORTED" || m.messageType === "SUPPORT_ESCALATED";
              if (isNotice) {
                const isReport = m.messageType === "CHAT_REPORTED";
                return (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl bg-white border border-gray-200 border-l-4 text-xs space-y-1 ${
                      isReport ? "border-l-rose-600" : "border-l-sky-600"
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-gray-900">
                      <span>{isReport ? "Đã báo cáo đoạn chat gửi Admin" : "Đã liên hệ Admin hỗ trợ"}</span>
                      <span className="text-[10px] text-gray-400 font-normal">
                        {new Date(m.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-gray-700 leading-relaxed">{m.message}</p>
                  </div>
                );
              }
              return (
                <div key={m.id} className={`group flex flex-col ${isDistributor ? "items-end" : "items-start"}`}>
                  <div className="flex items-center gap-2 mb-0.5 px-1">
                    <span className="text-[10px] text-gray-400">
                      {formatOrderMessageSender(m, "DISTRIBUTOR", {
                        driverName,
                        customerName: receiverName,
                      })}
                    </span>
                    {!isDistributor && !isAdminChannel && (
                      <button
                        type="button"
                        onClick={() => setReportModal({ open: true, mode: "REPORT", message: m })}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[10px] text-rose-600 hover:underline inline-flex items-center gap-0.5 transition-opacity cursor-pointer"
                        title="Báo cáo tin nhắn này gửi qua Admin"
                      >
                        <Flag size={10} />
                        <span>Báo cáo</span>
                      </button>
                    )}
                  </div>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 leading-relaxed ${
                      isDistributor
                        ? "bg-blue-700 text-white rounded-br-sm"
                        : "bg-white text-gray-800 border border-gray-200 rounded-bl-sm"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.message}</p>
                    <span className={`block text-[10px] mt-1 text-right ${isDistributor ? "text-blue-100" : "text-gray-400"}`}>
                      {new Date(m.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-3 py-2 border-t border-gray-100 bg-white flex flex-wrap gap-1.5 text-[11px]">
          {(isAdminChannel
            ? [
                "Nhờ Admin hỗ trợ liên hệ khách không nghe máy tại điểm giao.",
                "Cần Admin ghi nhận tình huống khiếu nại bàn giao đơn hàng.",
              ]
            : [
                "Xe lạnh đang đến gần địa chỉ nhận hàng, anh/chị giữ máy nhé.",
                "Đơn hàng đã tới điểm giao, mình chuẩn bị bàn giao cho anh/chị ạ.",
              ]
          ).map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleSend(chip)}
              className="px-2.5 py-1 rounded-full bg-stone-100 hover:bg-blue-50 text-stone-700 hover:text-blue-800 border border-stone-200 transition-colors cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>

        {typingUser && (
          <div className="px-4 py-1 text-[11px] italic text-gray-500 bg-gray-50 border-t border-gray-100">
            {formatTypingPartnerName(typingUser.senderName, activeChannel, "DISTRIBUTOR", {
              driverName,
              customerName: receiverName,
            })}{" "}
            đang soạn tin...
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-3 border-t border-gray-100 bg-white flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              sendTyping(e.target.value.trim().length > 0);
            }}
            placeholder={isAdminChannel ? "Nhắn tin riêng gửi Quản trị viên..." : "Nhập tin nhắn gửi khách hàng..."}
            className="flex-1 h-9 px-3 rounded-xl border border-gray-200 bg-gray-50 text-xs outline-none focus:bg-white focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-9 px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-gray-200 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Send size={13} />
            <span>Gửi</span>
          </button>
        </form>
      </section>

      <ReportChatModal
        isOpen={reportModal.open}
        onClose={() => setReportModal((prev) => ({ ...prev, open: false }))}
        orderCode={orderCode}
        reporterRole="DISTRIBUTOR"
        reporterName={senderDisplay}
        reporterEmail={user?.email}
        sourceChannel="DELIVERY"
        initialMode={reportModal.mode}
        reportedMessage={reportModal.message}
        onSuccess={() => {
          setAdminThreadActive(true);
          setActiveChannel("ADMIN_DELIVERY");
          loadMessages("ADMIN_DELIVERY");
        }}
      />
    </>
  );
}
