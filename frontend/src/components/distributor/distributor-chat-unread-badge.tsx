"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeToDistributorChanges } from "@/features/distributor/realtime";
import type { ShipmentConversation } from "@/features/distributor/chat-types";
import { useDistributorChatSocket } from "@/features/distributor/useDistributorChatSocket";
import { distributorChatService } from "@/services/distributor-chat.service";
import { setDistributorChatUnreadCount, useDistributorChatUnreadCount } from "@/features/distributor/distributor-chat-unread-store";

function totalUnread(conversations: ShipmentConversation[]) {
  return conversations.reduce((total, conversation) => total + conversation.unreadCount, 0);
}

/** Keeps the sidebar count fresh without creating another STOMP client. */
export function DistributorChatUnreadBadge() {
  const [conversations, setConversations] = useState<ShipmentConversation[]>([]);
  const unread = useDistributorChatUnreadCount();
  const refreshTimer = useRef<number | null>(null);
  const { subscribe } = useDistributorChatSocket();

  const refresh = useCallback(async () => {
    try {
      const nextConversations = await distributorChatService.getInbox();
      setConversations(nextConversations);
      setDistributorChatUnreadCount(totalUnread(nextConversations));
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

  useEffect(() => {
    void refresh();
    const unsubscribeSse = subscribeToDistributorChanges(scheduleRefresh);
    return () => {
      unsubscribeSse();
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [refresh, scheduleRefresh]);

  useEffect(() => {
    const unsubscriptions = conversations.map((conversation) =>
      subscribe(conversation.shipmentCode, scheduleRefresh)
    );
    return () => unsubscriptions.forEach((unsubscribe) => unsubscribe());
  }, [conversations, scheduleRefresh, subscribe]);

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
