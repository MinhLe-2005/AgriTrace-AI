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

/** Applies a local read action without discarding unread conversations hidden by a filter. */
export function decrementDistributorChatUnreadCount(amount: number) {
  setDistributorChatUnreadCount(unreadCount - Math.max(0, amount));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return unreadCount;
}

/** The Sidebar owns the one SSE refresh; any view can read its live total. */
export function useDistributorChatUnreadCount() {
  return useSyncExternalStore(subscribe, snapshot, () => 0);
}
