"use client";

import Link from "next/link";
import { ExternalLink, MessageSquare } from "lucide-react";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/ui/states";
import type { ShipmentConversation } from "@/features/distributor/chat-types";
import { DistributorChatInbox } from "@/features/distributor/DistributorChatInbox";
import { DistributorShipmentChatPanel } from "@/features/distributor/DistributorShipmentChatPanel";

/** Split-pane shipment inbox + real-time chat for Admin, Warehouse, and Distributor. */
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
      <section className="min-w-0 space-y-2.5">
        {selectedConversation ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 px-3.5 py-2 text-xs">
              <span className="truncate font-semibold text-amber-950">
                Chuyến <span className="font-mono">{selectedConversation.shipmentCode}</span>
                {selectedConversation.route ? ` · ${selectedConversation.route}` : ""}
              </span>
              <Link
                href={`/dashboard/distributor/shipments/${encodeURIComponent(selectedConversation.shipmentCode)}`}
                className="inline-flex shrink-0 items-center gap-1 font-bold text-amber-800 hover:underline"
              >
                Xem hành trình &amp; đối soát <ExternalLink size={12} />
              </Link>
            </div>
            <DistributorShipmentChatPanel
              key={selectedConversation.shipmentCode}
              shipmentCode={selectedConversation.shipmentCode}
            />
          </>
        ) : (
          <EmptyState
            title="Chọn một chuyến để trao đổi"
            description="Inbox liệt kê các chuyến đã được gán Nhà phân phối. Chọn một chuyến để xem và gửi tin điều phối thời gian thực."
            action={<MessageSquare className="text-amber-700" size={24} />}
          />
        )}
      </section>
    </div>
  );
}
