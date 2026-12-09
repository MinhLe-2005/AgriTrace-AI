"use client";

import { Client, type IMessage, type StompSubscription } from "@stomp/stompjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "@/stores/auth-store";

const HEARTBEAT_MS = 10_000;
const RECONNECT_DELAY_MS = 3_000;

export type DistributorChatMessage = {
  id: string;
  shipmentCode: string;
  senderEmail: string;
  senderName: string;
  senderRole: "ADMIN" | "DISTRIBUTOR";
  content: string;
  readByMe: boolean;
  sentAt: string;
};

export type DistributorChatConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

type ConnectionSnapshot = {
  status: DistributorChatConnectionStatus;
  error: string | null;
};

type MessageHandler = (message: DistributorChatMessage) => void;

type UseDistributorChatSocketOptions = {
  shipmentCode?: string | null;
  onMessageReceived?: MessageHandler;
  enabled?: boolean;
};

function distributorWebSocketUrl() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080/api/v1";
  const serverUrl = apiUrl.replace(/\/api\/v1\/?$/, "");
  return `${serverUrl.replace(/^http/, "ws")}/ws/distributor`;
}

function cleanShipmentCode(value: string | null | undefined) {
  return value?.trim() ?? "";
}

function destinationFor(shipmentCode: string) {
  return `/user/queue/distributor/chat/${cleanShipmentCode(shipmentCode)}`;
}

function parseMessage(frame: IMessage): DistributorChatMessage | null {
  try {
    const raw = JSON.parse(frame.body) as { data?: DistributorChatMessage } | DistributorChatMessage;
    if ("data" in raw && raw.data) return raw.data;
    return raw as DistributorChatMessage;
  } catch {
    return null;
  }
}

/**
 * One STOMP client for all Distributor/Admin chat screens. Subscription intent
 * survives reconnects, while physical STOMP subscriptions are recreated only
 * when the connection comes back.
 */
class DistributorChatSocketManager {
  private client: Client | null = null;
  private accessToken: string | undefined;
  private consumers = 0;
  private generation = 0;
  private snapshot: ConnectionSnapshot = { status: "disconnected", error: null };
  private readonly stateListeners = new Set<(next: ConnectionSnapshot) => void>();
  private readonly handlers = new Map<string, Map<symbol, MessageHandler>>();
  private readonly stompSubscriptions = new Map<string, StompSubscription>();

  acquire(accessToken: string | undefined) {
    this.consumers += 1;
    this.setAccessToken(accessToken);
    this.connect();
  }

  release() {
    this.consumers = Math.max(0, this.consumers - 1);
    if (this.consumers === 0) this.deactivate("disconnected");
  }

  setAccessToken(accessToken: string | undefined) {
    if (this.accessToken === accessToken) return;
    this.accessToken = accessToken;
    this.deactivate(accessToken ? "connecting" : "disconnected");
    if (accessToken && this.consumers > 0) this.connect();
  }

  subscribeState(listener: (next: ConnectionSnapshot) => void) {
    this.stateListeners.add(listener);
    listener(this.snapshot);
    return () => this.stateListeners.delete(listener);
  }

  subscribe(shipmentCode: string, handler: MessageHandler) {
    const destination = destinationFor(shipmentCode);
    if (!cleanShipmentCode(shipmentCode)) return () => undefined;
    const key = Symbol(destination);
    const destinationHandlers = this.handlers.get(destination) ?? new Map<symbol, MessageHandler>();
    destinationHandlers.set(key, handler);
    this.handlers.set(destination, destinationHandlers);
    this.ensureStompSubscription(destination);
    this.connect();

    return () => {
      const currentHandlers = this.handlers.get(destination);
      if (!currentHandlers) return;
      currentHandlers.delete(key);
      if (currentHandlers.size > 0) return;
      this.handlers.delete(destination);
      this.stompSubscriptions.get(destination)?.unsubscribe();
      this.stompSubscriptions.delete(destination);
    };
  }

  publish(shipmentCode: string, payload: { content: string; clientMessageId?: string }) {
    const code = cleanShipmentCode(shipmentCode);
    if (!code || !this.client?.connected) return false;
    try {
      this.client.publish({
        destination: `/app/distributor/shipments/${code}/chat`,
        body: JSON.stringify(payload),
      });
      return true;
    } catch {
      this.setSnapshot({ status: "reconnecting", error: "Không thể gửi qua kết nối trực tiếp. Đang kết nối lại." });
      return false;
    }
  }

  private connect() {
    if (!this.accessToken || this.consumers === 0 || this.client?.active) return;
    const token = this.accessToken;
    const generation = ++this.generation;
    this.setSnapshot({ status: "connecting", error: null });
    const client = new Client({
      brokerURL: distributorWebSocketUrl(),
      connectHeaders: { Authorization: `Bearer ${token}` },
      reconnectDelay: RECONNECT_DELAY_MS,
      heartbeatIncoming: HEARTBEAT_MS,
      heartbeatOutgoing: HEARTBEAT_MS,
      debug: () => undefined,
      onConnect: () => {
        if (!this.isCurrent(client, generation)) return;
        this.setSnapshot({ status: "connected", error: null });
        this.handlers.forEach((_, destination) => this.ensureStompSubscription(destination));
      },
      onStompError: () => {
        if (!this.isCurrent(client, generation)) return;
        this.setSnapshot({ status: "reconnecting", error: "Máy chủ từ chối kết nối chat. Đang thử lại." });
      },
      onWebSocketClose: () => {
        if (!this.isCurrent(client, generation)) return;
        this.stompSubscriptions.clear();
        this.setSnapshot({
          status: this.accessToken ? "reconnecting" : "disconnected",
          error: this.accessToken ? "Mất kết nối chat. Đang kết nối lại." : null,
        });
      },
      onWebSocketError: () => {
        if (!this.isCurrent(client, generation)) return;
        this.setSnapshot({ status: "reconnecting", error: "Mất kết nối chat. Đang kết nối lại." });
      },
    });
    this.client = client;
    client.activate();
  }

  private deactivate(nextStatus: DistributorChatConnectionStatus) {
    this.generation += 1;
    this.stompSubscriptions.forEach((subscription) => subscription.unsubscribe());
    this.stompSubscriptions.clear();
    const client = this.client;
    this.client = null;
    if (client?.active) void client.deactivate();
    this.setSnapshot({ status: nextStatus, error: null });
  }

  private ensureStompSubscription(destination: string) {
    if (!this.client?.connected || this.stompSubscriptions.has(destination)) return;
    this.stompSubscriptions.set(
      destination,
      this.client.subscribe(destination, (frame) => {
        const message = parseMessage(frame);
        if (!message) return;
        this.handlers.get(destination)?.forEach((handler) => handler(message));
      })
    );
  }

  private isCurrent(client: Client, generation: number) {
    return this.client === client && this.generation === generation;
  }

  private setSnapshot(next: ConnectionSnapshot) {
    this.snapshot = next;
    this.stateListeners.forEach((listener) => listener(next));
  }
}

const socketManager = new DistributorChatSocketManager();

// Logout and token refresh close the shared client immediately, including when
// navigation has already unmounted a chat component.
if (typeof window !== "undefined") {
  useAuthStore.subscribe((state, previousState) => {
    if (state.accessToken !== previousState.accessToken) socketManager.setAccessToken(state.accessToken);
  });
}

export function useDistributorChatSocket({
  shipmentCode,
  onMessageReceived,
  enabled = true,
}: UseDistributorChatSocketOptions = {}) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const onMessageRef = useRef(onMessageReceived);
  const ownedSubscriptionsRef = useRef(new Map<string, Set<() => void>>());
  const [connection, setConnection] = useState<ConnectionSnapshot>({ status: "disconnected", error: null });
  onMessageRef.current = onMessageReceived;

  useEffect(() => {
    socketManager.acquire(accessToken);
    const stopListening = socketManager.subscribeState(setConnection);
    return () => {
      stopListening();
      socketManager.release();
    };
  }, [accessToken]);

  const unsubscribe = useCallback((code: string) => {
    const cleanCode = cleanShipmentCode(code);
    const cleanups = ownedSubscriptionsRef.current.get(cleanCode);
    cleanups?.forEach((cleanup) => cleanup());
    ownedSubscriptionsRef.current.delete(cleanCode);
  }, []);

  const subscribe = useCallback(
    (code: string, handler: MessageHandler) => {
      const cleanCode = cleanShipmentCode(code);
      if (!cleanCode) return () => undefined;
      const cleanup = socketManager.subscribe(cleanCode, handler);
      const cleanups = ownedSubscriptionsRef.current.get(cleanCode) ?? new Set<() => void>();
      cleanups.add(cleanup);
      ownedSubscriptionsRef.current.set(cleanCode, cleanups);
      return () => {
        cleanup();
        const current = ownedSubscriptionsRef.current.get(cleanCode);
        current?.delete(cleanup);
        if (current?.size === 0) ownedSubscriptionsRef.current.delete(cleanCode);
      };
    },
    []
  );

  useEffect(() => {
    if (!enabled || !shipmentCode || !onMessageRef.current) return;
    return subscribe(shipmentCode, (message) => onMessageRef.current?.(message));
  }, [enabled, shipmentCode, subscribe]);

  useEffect(
    () => () => {
      ownedSubscriptionsRef.current.forEach((cleanups) => cleanups.forEach((cleanup) => cleanup()));
      ownedSubscriptionsRef.current.clear();
    },
    []
  );

  const publish = useCallback(
    (code: string, payload: { content: string; clientMessageId?: string }) => socketManager.publish(code, payload),
    []
  );

  const connectionLabel =
    connection.status === "connected"
      ? "Đã kết nối"
      : connection.status === "connecting"
        ? "Đang kết nối"
        : connection.status === "reconnecting"
          ? "Đang kết nối lại"
          : "Mất kết nối";

  return {
    connected: connection.status === "connected",
    connectionStatus: connection.status,
    connectionError: connection.error,
    connectionLabel,
    publish,
    subscribe,
    unsubscribe,
  };
}
