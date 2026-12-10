"use client";

import { Client, type IMessage, type StompSubscription } from "@stomp/stompjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import type {
  ChatConnectionState,
  ChatConnectionStatus,
  DistributorChatMessage,
  SendMessagePayload,
} from "@/features/distributor/chat-types";

export type {
  ChatConnectionState,
  ChatConnectionStatus as DistributorChatConnectionStatus,
  DistributorChatMessage,
  SendMessagePayload,
} from "@/features/distributor/chat-types";

const HEARTBEAT_MS = 10_000;
const RECONNECT_DELAY_MS = 3_000;
const ERROR_DESTINATION = "/user/queue/distributor/chat/errors";

export type DistributorChatError = {
  code: string;
  message: string;
  retryAfterSeconds?: number | null;
};

export type DistributorChatTyping = {
  shipmentCode: string;
  senderEmail: string;
  senderName: string;
  senderRole: "ADMIN" | "DISTRIBUTOR";
  isTyping: boolean;
};

type MessageHandler = (message: DistributorChatMessage) => void;
type ErrorHandler = (error: DistributorChatError) => void;
type TypingHandler = (typing: DistributorChatTyping) => void;

type UseDistributorChatSocketOptions = {
  shipmentCode?: string | null;
  onMessageReceived?: MessageHandler;
  onTypingReceived?: TypingHandler;
  onError?: ErrorHandler;
  enabled?: boolean;
};

function distributorWebSocketUrl() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080/api/v1";
  const serverUrl = apiUrl.replace(/\/api\/v1\/?$/, "");
  return `${serverUrl.replace(/^http/, "ws")}/ws/distributor`;
}

function cleanShipmentCode(value: string | null | undefined) {
  return value?.trim().toUpperCase() ?? "";
}

function destinationFor(shipmentCode: string) {
  return `/user/queue/distributor/chat/${cleanShipmentCode(shipmentCode)}`;
}

function typingDestinationFor(shipmentCode: string) {
  return `${destinationFor(shipmentCode)}/typing`;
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

function parseError(frame: IMessage): DistributorChatError | null {
  try {
    const raw = JSON.parse(frame.body) as { data?: DistributorChatError } | DistributorChatError;
    if ("data" in raw && raw.data) return raw.data;
    return raw as DistributorChatError;
  } catch {
    return null;
  }
}

function parseTyping(frame: IMessage): DistributorChatTyping | null {
  try {
    const raw = JSON.parse(frame.body) as DistributorChatTyping | { data?: DistributorChatTyping };
    const typing = ("data" in raw && raw.data ? raw.data : raw) as DistributorChatTyping;
    return typing?.shipmentCode && typing.senderEmail ? typing : null;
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
  private refreshedForToken: string | undefined;
  private consumers = 0;
  private generation = 0;
  private snapshot: ChatConnectionState = { status: "disconnected", error: null };
  private readonly stateListeners = new Set<(next: ChatConnectionState) => void>();
  private readonly errorListeners = new Set<ErrorHandler>();
  private readonly handlers = new Map<string, Map<symbol, MessageHandler>>();
  private readonly typingHandlers = new Map<string, Map<symbol, TypingHandler>>();
  private readonly stompSubscriptions = new Map<string, StompSubscription>();
  private readonly typingSubscriptions = new Map<string, StompSubscription>();
  private errorSubscription: StompSubscription | null = null;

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
    this.refreshedForToken = undefined;
    this.deactivate(accessToken ? "connecting" : "disconnected");
    if (accessToken && this.consumers > 0) this.connect();
  }

  subscribeState(listener: (next: ChatConnectionState) => void) {
    this.stateListeners.add(listener);
    listener(this.snapshot);
    return () => this.stateListeners.delete(listener);
  }

  subscribeErrors(listener: ErrorHandler) {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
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

  subscribeTyping(shipmentCode: string, handler: TypingHandler) {
    const destination = typingDestinationFor(shipmentCode);
    if (!cleanShipmentCode(shipmentCode)) return () => undefined;
    const key = Symbol(destination);
    const destinationHandlers = this.typingHandlers.get(destination) ?? new Map<symbol, TypingHandler>();
    destinationHandlers.set(key, handler);
    this.typingHandlers.set(destination, destinationHandlers);
    this.ensureTypingSubscription(destination);
    this.connect();

    return () => {
      const currentHandlers = this.typingHandlers.get(destination);
      if (!currentHandlers) return;
      currentHandlers.delete(key);
      if (currentHandlers.size > 0) return;
      this.typingHandlers.delete(destination);
      this.typingSubscriptions.get(destination)?.unsubscribe();
      this.typingSubscriptions.delete(destination);
    };
  }

  publish(shipmentCode: string, payload: SendMessagePayload) {
    const code = cleanShipmentCode(shipmentCode);
    if (!code || !payload.clientMessageId || !this.client?.connected) return false;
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

  publishTyping(shipmentCode: string, isTyping: boolean) {
    const code = cleanShipmentCode(shipmentCode);
    if (!code || !this.client?.connected) return false;
    try {
      this.client.publish({
        destination: `/app/distributor/shipments/${code}/typing`,
        body: JSON.stringify({ isTyping }),
      });
      return true;
    } catch {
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
        this.ensureErrorSubscription();
        this.handlers.forEach((_, destination) => this.ensureStompSubscription(destination));
        this.typingHandlers.forEach((_, destination) => this.ensureTypingSubscription(destination));
      },
      onStompError: () => {
        if (!this.isCurrent(client, generation)) return;
        this.setSnapshot({ status: "reconnecting", error: "Máy chủ từ chối kết nối chat. Đang thử lại." });
        if (token && this.refreshedForToken !== token) {
          this.refreshedForToken = token;
          void api.get("/users/me").catch(() => undefined);
        }
      },
      onWebSocketClose: () => {
        if (!this.isCurrent(client, generation)) return;
        this.errorSubscription = null;
        this.stompSubscriptions.clear();
        this.typingSubscriptions.clear();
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

  private deactivate(nextStatus: ChatConnectionStatus) {
    this.generation += 1;
    this.errorSubscription?.unsubscribe();
    this.errorSubscription = null;
    this.stompSubscriptions.forEach((subscription) => subscription.unsubscribe());
    this.stompSubscriptions.clear();
    this.typingSubscriptions.forEach((subscription) => subscription.unsubscribe());
    this.typingSubscriptions.clear();
    const client = this.client;
    this.client = null;
    if (client?.active) void client.deactivate();
    this.setSnapshot({ status: nextStatus, error: null });
  }

  private ensureErrorSubscription() {
    if (!this.client?.connected || this.errorSubscription) return;
    this.errorSubscription = this.client.subscribe(ERROR_DESTINATION, (frame) => {
      const chatError = parseError(frame);
      if (!chatError) return;
      this.errorListeners.forEach((listener) => listener(chatError));
    });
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

  private ensureTypingSubscription(destination: string) {
    if (!this.client?.connected || this.typingSubscriptions.has(destination)) return;
    this.typingSubscriptions.set(
      destination,
      this.client.subscribe(destination, (frame) => {
        const typing = parseTyping(frame);
        if (!typing) return;
        this.typingHandlers.get(destination)?.forEach((handler) => handler(typing));
      })
    );
  }

  private isCurrent(client: Client, generation: number) {
    return this.client === client && this.generation === generation;
  }

  private setSnapshot(next: ChatConnectionState) {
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
  onTypingReceived,
  onError,
  enabled = true,
}: UseDistributorChatSocketOptions = {}) {
  const onMessageRef = useRef(onMessageReceived);
  const onTypingRef = useRef(onTypingReceived);
  const onErrorRef = useRef(onError);
  const ownedSubscriptionsRef = useRef(new Map<string, Set<() => void>>());
  const [connection, setConnection] = useState<ChatConnectionState>({ status: "disconnected", error: null });
  onMessageRef.current = onMessageReceived;
  onTypingRef.current = onTypingReceived;
  onErrorRef.current = onError;

  useEffect(() => {
    socketManager.acquire(useAuthStore.getState().accessToken);
    const stopListening = socketManager.subscribeState(setConnection);
    const stopErrorListening = socketManager.subscribeErrors((chatError) => onErrorRef.current?.(chatError));
    return () => {
      stopListening();
      stopErrorListening();
      socketManager.release();
    };
  }, []);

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

  useEffect(() => {
    if (!enabled || !shipmentCode || !onTypingRef.current) return;
    return socketManager.subscribeTyping(shipmentCode, (typing) => onTypingRef.current?.(typing));
  }, [enabled, shipmentCode]);

  useEffect(() => {
    const ownedSubscriptions = ownedSubscriptionsRef.current;
    return () => {
      ownedSubscriptions.forEach((cleanups) => cleanups.forEach((cleanup) => cleanup()));
      ownedSubscriptions.clear();
    };
  }, []);

  const publish = useCallback(
    (code: string, payload: SendMessagePayload) => socketManager.publish(code, payload),
    []
  );

  const typingActiveRef = useRef(false);
  const typingTimerRef = useRef<number | null>(null);
  const sendTyping = useCallback((code: string, isTyping: boolean) => {
    const cleanCode = cleanShipmentCode(code);
    if (!cleanCode) return;
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
    if (typingActiveRef.current !== isTyping) {
      typingActiveRef.current = isTyping;
      socketManager.publishTyping(cleanCode, isTyping);
    }
    if (isTyping) {
      typingTimerRef.current = window.setTimeout(() => {
        typingActiveRef.current = false;
        typingTimerRef.current = null;
        socketManager.publishTyping(cleanCode, false);
      }, 2_800);
    } else {
      typingTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
      if (typingActiveRef.current && shipmentCode) socketManager.publishTyping(shipmentCode, false);
      typingActiveRef.current = false;
      typingTimerRef.current = null;
    },
    [shipmentCode]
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
    sendTyping,
    subscribe,
    unsubscribe,
  };
}
