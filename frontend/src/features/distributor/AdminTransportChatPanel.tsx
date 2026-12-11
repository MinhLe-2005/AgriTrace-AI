"use client";

import { MessageSquare } from "lucide-react";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/ui/states";
import type { ShipmentConversation } from "@/features/distributor/chat-types";
import { DistributorChatInbox } from "@/features/distributor/DistributorChatInbox";
import { DistributorShipmentChatPanel } from "@/features/distributor/DistributorShipmentChatPanel";

/** Admin view over every shipment that has an assigned Distributor. */
export function AdminTransportChatPanel() {
  const [selectedConversation, setSelectedConversation] = useState<ShipmentConversation | null>(null);
  const refreshSelectedConversation = useCallback((conversations: ShipmentConversation[]) => {
    setSelectedConversation((current) => {
      if (!current) return current;
      return conversations.find((conversation) => conversation.shipmentCode === current.shipmentCode) ?? current;
    });
  }, []);

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(20rem,0.85fr)_minmax(0,1.15fr)]">
      <section className="min-w-0">
        <DistributorChatInbox
          selectedShipmentCode={selectedConversation?.shipmentCode}
          onConversationSelect={setSelectedConversation}
          onConversationsChange={refreshSelectedConversation}
        />
      </section>
      <section className="min-w-0">
        {selectedConversation ? (
          <DistributorShipmentChatPanel
            key={selectedConversation.shipmentCode}
            shipmentCode={selectedConversation.shipmentCode}
          />
        ) : (
          <EmptyState
            title="Chọn một chuyến để trao đổi"
            description="Inbox liệt kê toàn bộ chuyến đã được gán Nhà phân phối. Chọn một chuyến để xem và gửi tin điều phối thời gian thực."
            action={<MessageSquare className="text-amber-700" size={24} />}
          />
        )}
      </section>
    </div>
  );
}
