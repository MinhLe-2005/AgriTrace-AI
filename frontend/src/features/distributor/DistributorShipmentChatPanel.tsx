"use client";

import { AlertCircle, LoaderCircle, MessageSquare, RefreshCw, Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { shipmentDate } from "@/components/distributor/distributor-ui";
import {
  mergeDistributorChatMessages,
  distributorChatService,
} from "@/services/distributor-chat.service";
import type { DistributorChatMessage, SendMessagePayload } from "@/features/distributor/chat-types";
import {
  useDistributorChatSocket,
  type DistributorChatError,
  type DistributorChatTyping,
} from "@/features/distributor/useDistributorChatSocket";
import { getApiErrorMessage } from "@/lib/api";
import { DISTRIBUTOR_COORDINATOR_DISPLAY_NAME } from "@/features/order-chat/chat-display";
import { useAuthStore } from "@/stores/auth-store";

type PendingMessage = {
  clientMessageId: string;
  content: string;
  sentAt: string;
  status: "sending" | "failed";
  error?: string;
};

const DELIVERY_CONFIRMATION_TIMEOUT_MS = 10_000;

function newClientMessageId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function senderLabel(message: DistributorChatMessage, myEmail?: string, myRoleLabel = "Nhà phân phối") {
  const mine = Boolean(myEmail && message.senderEmail.toLowerCase() === myEmail.toLowerCase());
  if (mine) return `Bạn · ${myRoleLabel}`;
  if (message.senderRole === "ADMIN") return DISTRIBUTOR_COORDINATOR_DISPLAY_NAME;
  return `Tài xế / ĐVVC · ${message.senderName}`;
}

/**
 * Private Admin ↔ Distributor shipment chat. The socket subscription is
 * registered by the hook before this component asks REST for history, so a
 * message received in that small interval is merged by database message ID.
 */
export function DistributorShipmentChatPanel({ shipmentCode }: { shipmentCode: string }) {
  const user = useAuthStore((state) => state.user);
  const myRoleLabel = user?.roles?.some((role) => ["ADMIN", "ROLE_ADMIN"].includes(String(role)))
    ? "Quản trị viên"
    : user?.roles?.some((role) =>
          ["WAREHOUSE", "ROLE_WAREHOUSE", "WAREHOUSE_STAFF", "ROLE_WAREHOUSE_STAFF"].includes(
            String(role)
          )
        )
      ? "Thủ kho"
      : "Nhà phân phối";
  const [messages, setMessages] = useState<DistributorChatMessage[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [typingUser, setTypingUser] = useState<Pick<DistributorChatTyping, "senderName" | "senderRole"> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const confirmationTimers = useRef(new Map<string, number>());
  const typingExpiryTimer = useRef<number | null>(null);
  const hadLiveConnection = useRef(false);
  const markPendingFailed = useCallback((clientMessageId: string, error: string) => {
    const timer = confirmationTimers.current.get(clientMessageId);
    if (timer !== undefined) window.clearTimeout(timer);
    confirmationTimers.current.delete(clientMessageId);
    setPending((current) => current.map((item) => (
      item.clientMessageId === clientMessageId ? { ...item, status: "failed", error } : item
    )));
  }, []);
  const handleSocketError = useCallback((chatError: DistributorChatError) => {
    setPending((current) => {
      const active = [...current].reverse().find((item) => item.status === "sending");
      if (!active) return current;
      const timer = confirmationTimers.current.get(active.clientMessageId);
      if (timer !== undefined) window.clearTimeout(timer);
      confirmationTimers.current.delete(active.clientMessageId);
      const retryHint = chatError.retryAfterSeconds
        ? ` Thử lại sau ${chatError.retryAfterSeconds} giây.`
        : "";
      return current.map((item) => (
        item.clientMessageId === active.clientMessageId
          ? { ...item, status: "failed", error: `${chatError.message}${retryHint}` }
          : item
      ));
    });
  }, []);
  const handleTyping = useCallback((typing: DistributorChatTyping) => {
    if (user?.email && typing.senderEmail.toLowerCase() === user.email.toLowerCase()) return;
    if (typingExpiryTimer.current !== null) window.clearTimeout(typingExpiryTimer.current);
    if (!typing.isTyping) {
      setTypingUser(null);
      typingExpiryTimer.current = null;
      return;
    }
    setTypingUser({ senderName: typing.senderName, senderRole: typing.senderRole });
    typingExpiryTimer.current = window.setTimeout(() => {
      setTypingUser(null);
      typingExpiryTimer.current = null;
    }, 2_800);
  }, [user?.email]);
  const { connected, connectionLabel, connectionStatus, publish, sendTyping } = useDistributorChatSocket({
    shipmentCode,
    onError: handleSocketError,
    onTypingReceived: handleTyping,
    onMessageReceived: (incoming) => {
      setMessages((current) => mergeDistributorChatMessages(current, incoming));
      if (incoming.clientMessageId) {
        window.clearTimeout(confirmationTimers.current.get(incoming.clientMessageId));
        confirmationTimers.current.delete(incoming.clientMessageId);
        setPending((current) => current.filter((item) => item.clientMessageId !== incoming.clientMessageId));
      }
      const mine = Boolean(
        user?.email && incoming.senderEmail.toLowerCase() === user.email.toLowerCase()
      );
      if (!mine) {
        void distributorChatService.markMessagesRead(shipmentCode, [incoming.id]).catch(() => undefined);
      }
    },
  });

  const loadHistory = useCallback(async () => {
    try {
      const history = await distributorChatService.getMessages(shipmentCode);
      setMessages((current) => mergeDistributorChatMessages(current, history));
      const receivedClientIds = new Set(
        history.map((message) => message.clientMessageId).filter((id): id is string => Boolean(id))
      );
      if (receivedClientIds.size > 0) {
        receivedClientIds.forEach((id) => {
          window.clearTimeout(confirmationTimers.current.get(id));
          confirmationTimers.current.delete(id);
        });
        setPending((current) => current.filter((item) => !receivedClientIds.has(item.clientMessageId)));
      }
      setLoadError(null);
    } catch {
      setLoadError("Không thể tải lịch sử trao đổi điều phối.");
    } finally {
      setLoading(false);
    }
  }, [shipmentCode]);

  useEffect(() => {
    // useDistributorChatSocket's subscription effect is declared before this
    // effect, so real-time delivery is active before REST history is fetched.
    void loadHistory();
  }, [loadHistory]);

  // STOMP restores subscriptions after reconnect, then history is reconciled
  // once to cover messages sent while the device was offline.
  useEffect(() => {
    if (!connected) return;
    if (hadLiveConnection.current) void loadHistory();
    hadLiveConnection.current = true;
  }, [connected, loadHistory]);

  useEffect(() => {
    if (user) return;
    setMessages([]);
    setPending([]);
    setInput("");
    setTypingUser(null);
  }, [user]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, pending.length]);

  useEffect(
    () => () => {
      confirmationTimers.current.forEach((timer) => window.clearTimeout(timer));
      confirmationTimers.current.clear();
      if (typingExpiryTimer.current !== null) window.clearTimeout(typingExpiryTimer.current);
    },
    []
  );

  /**
   * STOMP's publish call only confirms that the frame was handed to the
   * browser socket; it does not prove that the server persisted it or that
   * this tab received its post-commit echo.  Recover through REST with the
   * same clientMessageId so the backend's idempotency rule returns the
   * existing row instead of creating a duplicate.
   */
  const recoverViaRest = useCallback(async (payload: SendMessagePayload) => {
    try {
      const recovered = await distributorChatService.sendMessageFallback(shipmentCode, payload);
      setMessages((current) => mergeDistributorChatMessages(current, recovered));
      const timer = confirmationTimers.current.get(payload.clientMessageId);
      if (timer !== undefined) window.clearTimeout(timer);
      confirmationTimers.current.delete(payload.clientMessageId);
      setPending((current) => current.filter((item) => item.clientMessageId !== payload.clientMessageId));
    } catch (error) {
      markPendingFailed(
        payload.clientMessageId,
        getApiErrorMessage(error, "Không thể gửi tin nhắn đến máy chủ.")
      );
    }
  }, [markPendingFailed, shipmentCode]);

  const awaitConfirmation = useCallback((payload: SendMessagePayload) => {
    const timer = window.setTimeout(() => {
      confirmationTimers.current.delete(payload.clientMessageId);
      // A live STOMP connection can still lose its subscription or post-commit
      // echo.  REST is the reliable fallback even when `connected` is true.
      void recoverViaRest(payload);
    }, DELIVERY_CONFIRMATION_TIMEOUT_MS);
    confirmationTimers.current.set(payload.clientMessageId, timer);
  }, [recoverViaRest]);

  const deliver = useCallback(async (payload: SendMessagePayload) => {
    if (connected && publish(shipmentCode, payload)) {
      awaitConfirmation(payload);
      return;
    }

    await recoverViaRest(payload);
  }, [awaitConfirmation, connected, publish, recoverViaRest, shipmentCode]);

  async function sendMessage(event?: React.FormEvent<HTMLFormElement>, retry?: PendingMessage) {
    event?.preventDefault();
    if (submitting) return;
    const content = (retry?.content ?? input).trim();
    if (!content) return;
    if (!retry) sendTyping(shipmentCode, false);

    const payload: SendMessagePayload = {
      content,
      clientMessageId: retry?.clientMessageId ?? newClientMessageId(),
    };
    if (retry) {
      setPending((current) => current.map((item) => (
        item.clientMessageId === payload.clientMessageId ? { ...item, status: "sending", error: undefined } : item
      )));
    } else {
      setPending((current) => [...current, {
        clientMessageId: payload.clientMessageId,
        content,
        sentAt: new Date().toISOString(),
        status: "sending",
      }]);
      setInput("");
    }

    setSubmitting(true);
    try {
      await deliver(payload);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 bg-amber-50/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquare size={17} className="shrink-0 text-amber-700" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-gray-900">Trao đổi điều phối</h2>
            <p className="truncate text-[11px] text-gray-500">Kênh điều phối Admin / Kho ↔ Nhà phân phối · {shipmentCode}</p>
          </div>
        </div>
        <span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${connectionStatus === "connected" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {connectionStatus === "connected" ? "● " : "○ "}{connectionLabel}
        </span>
      </div>

      <div ref={scrollRef} className="max-h-96 space-y-3 overflow-y-auto bg-stone-50/60 p-4 text-xs">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-gray-500"><LoaderCircle size={16} className="animate-spin" />Đang tải trao đổi...</div>
        ) : loadError && messages.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-gray-500">{loadError}</p>
            <button type="button" onClick={() => { setLoading(true); void loadHistory(); }} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline"><RefreshCw size={13} />Thử lại</button>
          </div>
        ) : messages.length === 0 && pending.length === 0 ? (
          <p className="py-8 text-center text-gray-400">Chưa có trao đổi điều phối cho chuyến này.</p>
        ) : (
          <>
            {messages.map((message) => {
              const mine = Boolean(user?.email && message.senderEmail.toLowerCase() === user.email.toLowerCase());
              return (
                <article key={message.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                  <p className="mb-1 px-1 text-[10px] text-gray-500">{senderLabel(message, user?.email, myRoleLabel)} · {shipmentDate(message.sentAt)}</p>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 leading-relaxed ${mine ? "rounded-br-sm bg-amber-800 text-white" : "rounded-bl-sm border border-gray-200 bg-white text-gray-800"}`}>
                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                  </div>
                </article>
              );
            })}
            {pending.map((message) => (
              <article key={message.clientMessageId} className="flex flex-col items-end">
                <p className="mb-1 px-1 text-[10px] text-gray-500">Bạn · {myRoleLabel} · {shipmentDate(message.sentAt)}</p>
                <div className={`max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 leading-relaxed ${message.status === "failed" ? "border border-rose-200 bg-rose-50 text-rose-900" : "bg-amber-200 text-amber-950"}`}>
                  <p className="whitespace-pre-wrap break-words">{message.content}</p>
                  <p className="mt-1 flex items-center justify-end gap-1 text-[10px] font-semibold">
                    {message.status === "sending" ? <><LoaderCircle size={11} className="animate-spin" />Đang gửi</> : <><AlertCircle size={11} />{message.error || "Gửi thất bại"}</>}
                  </p>
                  {message.status === "failed" && (
                    <button type="button" onClick={() => void sendMessage(undefined, message)} disabled={submitting} className="mt-2 text-[10px] font-extrabold underline disabled:opacity-50">Gửi lại</button>
                  )}
                </div>
              </article>
            ))}
          </>
        )}
      </div>

      {typingUser && (
        <div className="border-t border-amber-100 bg-amber-50 px-4 py-2 text-[11px] italic text-amber-900">
          {typingUser.senderRole === "ADMIN"
            ? DISTRIBUTOR_COORDINATOR_DISPLAY_NAME
            : `Tài xế / ĐVVC${typingUser.senderName ? ` ${typingUser.senderName}` : ""}`}{" "}
          đang soạn tin nhắn…
        </div>
      )}

      <form onSubmit={(event) => void sendMessage(event)} className="flex items-center gap-2 border-t border-gray-100 bg-white p-3">
        <input
          value={input}
          onChange={(event) => {
            const next = event.target.value;
            setInput(next);
            sendTyping(shipmentCode, next.trim().length > 0);
          }}
          maxLength={2000}
          placeholder="Nhập tin nhắn điều phối..."
          className="h-10 min-w-0 flex-1 rounded-xl border border-gray-200 bg-gray-50 px-3 text-xs outline-none transition focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-100"
        />
        <button type="submit" disabled={submitting || !input.trim()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 text-xs font-bold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:bg-gray-200">
          {submitting ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}
          Gửi
        </button>
      </form>
    </section>
  );
}
