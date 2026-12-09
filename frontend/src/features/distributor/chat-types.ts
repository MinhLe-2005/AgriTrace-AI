export type DistributorChatMessage = {
  id: string;
  shipmentCode: string;
  senderEmail: string;
  senderName: string;
  senderRole: "ADMIN" | "DISTRIBUTOR";
  content: string;
  readByMe: boolean;
  sentAt: string;
  clientMessageId?: string | null;
};

export type ShipmentConversation = {
  shipmentCode: string;
  orderCode: string | null;
  status: string;
  counterpartName: string;
  route: string;
  lastMessage: string | null;
  lastMessageTime: string | null;
  unreadCount: number;
};

export type ChatConnectionStatus = "disconnected" | "connecting" | "connected" | "reconnecting";

export type ChatConnectionState = {
  status: ChatConnectionStatus;
  error: string | null;
};

/** Reuse this UUID for the STOMP send and REST fallback of one user action. */
export type SendMessagePayload = {
  content: string;
  clientMessageId: string;
};
