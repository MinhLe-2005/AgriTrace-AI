import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";
import type {
  ChatConnectionState,
  DistributorChatMessage,
  SendMessagePayload,
  ShipmentConversation,
} from "@/features/distributor/chat-types";

type ApiPayload<T> = ApiResponse<T> | T;

function payload<T>(value: ApiPayload<T>) {
  return unpack(value);
}

function shipmentPath(shipmentCode: string) {
  return `/distributor/shipments/${encodeURIComponent(shipmentCode.trim())}/messages`;
}

/**
 * Merges REST and STOMP results without relying on timing: the database UUID is
 * the only message identity, so a REST fallback plus WebSocket echo stays one row.
 */
export function mergeDistributorChatMessages(
  current: DistributorChatMessage[],
  incoming: DistributorChatMessage | DistributorChatMessage[]
) {
  const next = [...current];
  const indexById = new Map(next.map((message, index) => [message.id, index]));
  for (const message of Array.isArray(incoming) ? incoming : [incoming]) {
    const index = indexById.get(message.id);
    if (index === undefined) {
      indexById.set(message.id, next.length);
      next.push(message);
    } else {
      // Preserve one entry while accepting a newer read state from REST/WS.
      next[index] = { ...next[index], ...message };
    }
  }
  return next.sort((first, second) => new Date(first.sentAt).getTime() - new Date(second.sentAt).getTime());
}

export const distributorChatService = {
  async getInbox(params?: { q?: string; unreadOnly?: boolean }): Promise<ShipmentConversation[]> {
    const { data } = await api.get<ApiPayload<ShipmentConversation[]>>("/distributor/chat/inbox", { params });
    return payload(data);
  },

  async getMessages(shipmentCode: string): Promise<DistributorChatMessage[]> {
    const { data } = await api.get<ApiPayload<DistributorChatMessage[]>>(shipmentPath(shipmentCode));
    return payload(data);
  },

  async sendMessageFallback(shipmentCode: string, message: SendMessagePayload): Promise<DistributorChatMessage> {
    const { data } = await api.post<ApiPayload<DistributorChatMessage>>(shipmentPath(shipmentCode), message);
    return payload(data);
  },

  async markMessagesRead(shipmentCode: string, messageIds?: string[]): Promise<number> {
    const { data } = await api.patch<ApiPayload<number>>(
      `${shipmentPath(shipmentCode)}/read`,
      messageIds === undefined ? undefined : { messageIds }
    );
    return payload(data);
  },
};

export type { ChatConnectionState, DistributorChatMessage, SendMessagePayload, ShipmentConversation };
