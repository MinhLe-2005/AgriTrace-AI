"use client";

import { useSyncExternalStore } from "react";

let unreadCount = 0;
const listeners = new Set<() => void>();

export function setDistributorChatUnreadCount(nextCount: number) {
  const normalized = Math.max(0, nextCount);
  if (unreadCount === normalized) return;
  unreadCount = normalized;
  listeners.forEach((listener) => listener());
}

export function useDistributorChatUnreadCount() {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => unreadCount,
    () => 0
  );
}
