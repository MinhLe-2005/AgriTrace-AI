"use client";

import Link from "next/link";
import { Filter, LoaderCircle, MapPin, MessageSquare, RefreshCw, Search, Truck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { ShipmentStatusBadge, shipmentDate } from "@/components/distributor/distributor-ui";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/states";
import type { ShipmentConversation } from "@/features/distributor/chat-types";
import { subscribeToDistributorChanges } from "@/features/distributor/realtime";
import {
  decrementDistributorChatUnreadCount,
  setDistributorChatUnreadCount,
} from "@/features/distributor/distributor-chat-unread-store";
import type { ShipmentStatus } from "@/features/distributor/types";
import { useDistributorChatSocket } from "@/features/distributor/useDistributorChatSocket";
import { distributorChatService } from "@/services/distributor-chat.service";

const SEARCH_DEBOUNCE_MS = 280;

type DistributorChatInboxProps = {
  selectedShipmentCode?: string | null;
  onConversationSelect?: (conversation: ShipmentConversation) => void;
  onConversationsChange?: (conversations: ShipmentConversation[]) => void;
  shipmentHref?: (shipmentCode: string) => string;
};

function orderByLatestMessage(conversations: ShipmentConversation[]) {
  return [...conversations].sort((first, second) => {
    const firstTime = first.lastMessageTime ? new Date(first.lastMessageTime).getTime() : 0;
    const secondTime = second.lastMessageTime ? new Date(second.lastMessageTime).getTime() : 0;
    return secondTime - firstTime;
  });
}

function totalUnread(conversations: ShipmentConversation[]) {
  return conversations.reduce((total, conversation) => total + Math.max(0, conversation.unreadCount || 0), 0);
}

function ConversationContent({ conversation }: { conversation: ShipmentConversation }) {
  const unread = conversation.unreadCount > 0;
  return (
    <div className="flex items-start gap-3 text-left">
      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
        <MessageSquare size={19} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-extrabold text-amber-950">{conversation.shipmentCode}</span>
          <ShipmentStatusBadge status={conversation.status as ShipmentStatus} />
          {unread && (
            <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
              {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount} chưa đọc
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
          <span>Đơn: <strong className="font-mono text-gray-700">{conversation.orderCode || "—"}</strong></span>
          <span className="inline-flex min-w-0 items-center gap-1"><MapPin size={12} className="shrink-0" />{conversation.route || "Chưa có tuyến"}</span>
        </div>
        <div className="mt-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`truncate text-xs ${unread ? "font-bold text-gray-900" : "text-gray-700"}`}>
              {conversation.lastMessage || "Chưa có tin nhắn"}
            </p>
            <p className="mt-1 truncate text-[11px] text-gray-500">{conversation.counterpartName || "Điều phối viên"}</p>
          </div>
          <time className="shrink-0 text-[10px] font-medium text-gray-400" dateTime={conversation.lastMessageTime ?? undefined}>
            {shipmentDate(conversation.lastMessageTime ?? undefined)}
          </time>
        </div>
      </div>
    </div>
  );
}

/** Shared, live Inbox for either the assigned Distributor or an Admin. */
export function DistributorChatInbox({
  selectedShipmentCode,
  onConversationSelect,
  onConversationsChange,
  shipmentHref = (shipmentCode) => `/dashboard/distributor/shipments/${encodeURIComponent(shipmentCode)}`,
}: DistributorChatInboxProps) {
  const [conversations, setConversations] = useState<ShipmentConversation[]>([]);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refreshTimer = useRef<number | null>(null);
  const { connectionLabel, connectionStatus, subscribe } = useDistributorChatSocket();

  const loadInbox = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    else setRefreshing(true);
    try {
      const response = await distributorChatService.getInbox({
        q: query.trim() || undefined,
        unreadOnly: unreadOnly || undefined,
      });
      const sorted = orderByLatestMessage(response);
      setConversations(sorted);
      onConversationsChange?.(sorted);
      // The Sidebar is mounted outside this page. Keep its badge in the same
      // state as the Inbox as soon as the list is refreshed.
      if (!query.trim() && !unreadOnly) setDistributorChatUnreadCount(totalUnread(sorted));
      setError(null);
    } catch {
      setError("Không thể tải hộp thư vận chuyển. Vui lòng thử lại.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onConversationsChange, query, unreadOnly]);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      void loadInbox();
    }, 150);
  }, [loadInbox]);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    void loadInbox(true);
  }, [loadInbox]);

  useEffect(() => {
    const unsubscribeSse = subscribeToDistributorChanges(scheduleRefresh);
    return () => {
      unsubscribeSse();
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [scheduleRefresh]);

  useEffect(() => {
    const unsubscriptions = conversations.map((conversation) =>
      subscribe(conversation.shipmentCode, scheduleRefresh)
    );
    return () => unsubscriptions.forEach((unsubscribe) => unsubscribe());
  }, [conversations, scheduleRefresh, subscribe]);

  const rowClass = (selected: boolean) =>
    `group block w-full rounded-2xl border p-4 shadow-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
      selected ? "border-amber-400 bg-amber-50/70 shadow-sm" : "border-gray-200 bg-white hover:border-amber-300 hover:shadow-sm"
    }`;

  const selectConversation = useCallback((conversation: ShipmentConversation) => {
    const selected = conversation.unreadCount > 0
      ? { ...conversation, unreadCount: 0 }
      : conversation;
    onConversationSelect?.(selected);
    if (conversation.unreadCount <= 0) return;

    // Clear the badge immediately for a responsive Inbox, then let the API
    // mark every incoming message of this shipment as read.  A failed request
    // reloads the authoritative count rather than leaving a false local state.
    const next = conversations
      .map((current) => current.shipmentCode === conversation.shipmentCode
        ? { ...current, unreadCount: 0 }
        : current)
      .filter((current) => !unreadOnly || current.unreadCount > 0);
    setConversations(next);
    onConversationsChange?.(next);
    decrementDistributorChatUnreadCount(conversation.unreadCount);
    void distributorChatService.markMessagesRead(conversation.shipmentCode).catch(() => {
      void loadInbox();
    });
  }, [conversations, loadInbox, onConversationSelect, onConversationsChange, unreadOnly]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${connectionStatus === "connected" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
          {connectionStatus === "connected" ? "● " : "○ "}{connectionLabel}
        </span>
        <button
          type="button"
          onClick={() => void loadInbox()}
          disabled={loading || refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {refreshing ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          Làm mới
        </button>
      </div>

      <section className="rounded-2xl border border-gray-200 bg-white p-3 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">Tìm theo mã chuyến hoặc mã đơn</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Tìm mã chuyến, mã đơn, mã lô hoặc kho..."
              className="h-10 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm outline-none transition focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-100"
            />
          </label>
          <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-gray-200 px-3 text-xs font-bold text-gray-700 hover:bg-gray-50">
            <Filter size={15} className="text-amber-700" />
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(event) => setUnreadOnly(event.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-amber-700 focus:ring-amber-600"
            />
            Chưa đọc
          </label>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadInbox()} />
      ) : conversations.length === 0 ? (
        <EmptyState
          title={unreadOnly ? "Không có tin nhắn chưa đọc" : "Chưa có hội thoại vận chuyển"}
          description={query ? "Không tìm thấy chuyến hoặc đơn hàng phù hợp." : "Các chuyến đã phân công Nhà phân phối sẽ xuất hiện tại đây."}
        />
      ) : (
        <section aria-label="Danh sách hội thoại" className="space-y-3">
          <div className="flex items-center justify-between px-1 text-xs text-gray-500">
            <span>{conversations.length} hội thoại</span>
            <span className="inline-flex items-center gap-1"><Truck size={13} /> Mới nhất trước</span>
          </div>
          {conversations.map((conversation) => {
            const selected = conversation.shipmentCode === selectedShipmentCode;
            if (onConversationSelect) {
              return (
                <button
                  key={conversation.shipmentCode}
                  type="button"
                  onClick={() => selectConversation(conversation)}
                  aria-pressed={selected}
                  className={rowClass(selected)}
                >
                  <ConversationContent conversation={conversation} />
                </button>
              );
            }
            return (
              <Link key={conversation.shipmentCode} href={shipmentHref(conversation.shipmentCode)} className={rowClass(false)}>
                <ConversationContent conversation={conversation} />
              </Link>
            );
          })}
        </section>
      )}
    </div>
  );
}
