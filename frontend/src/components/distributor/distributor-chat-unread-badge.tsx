"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeToDistributorChanges, type DistributorRealtimeEvent } from "@/features/distributor/realtime";
import type { ShipmentConversation } from "@/features/distributor/chat-types";
import { distributorChatService } from "@/services/distributor-chat.service";

function totalUnread(conversations: ShipmentConversation[]) {
  return conversations.reduce((total, conversation) => total + conversation.unreadCount, 0);
}

/** Keeps the sidebar count fresh without creating another STOMP client. */
export function DistributorChatUnreadBadge() {
  const [conversations, setConversations] = useState<ShipmentConversation[]>([]);
  const refreshTimer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      setConversations(await distributorChatService.getInbox());
    } catch {
      // A temporary badge failure must never interrupt the dashboard shell.
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      void refresh();
    }, 150);
  }, [refresh]);

  const handleRealtimeEvent = useCallback((event: DistributorRealtimeEvent) => {
    // Chat unread state is driven by the single SSE stream, not a second
    // notification WebSocket subscription. The backend only emits NEW_MESSAGE
    // to recipients, so sender tabs do not inflate their own badge.
    if (event.name === "notification" && event.notificationType === "NEW_MESSAGE") {
      scheduleRefresh();
    }
  }, [scheduleRefresh]);

  useEffect(() => {
    void refresh();
    const unsubscribeSse = subscribeToDistributorChanges(handleRealtimeEvent);
    return () => {
      unsubscribeSse();
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [handleRealtimeEvent, refresh]);

  const unread = totalUnread(conversations);
  if (unread === 0) return null;
  return (
    <span
      aria-label={`${unread} tin nhắn chưa đọc`}
      className="ml-2 min-w-5 rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[10px] font-extrabold text-white"
    >
      {unread > 99 ? "99+" : unread}
    </span>
  );
}
