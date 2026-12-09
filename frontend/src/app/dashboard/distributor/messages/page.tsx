"use client";

import { MessageSquare } from "lucide-react";

import { DistributorPageHeader } from "@/components/distributor/distributor-ui";
import { DistributorChatInbox } from "@/features/distributor/DistributorChatInbox";

export default function DistributorMessagesPage() {
  return (
    <div className="space-y-5">
      <DistributorPageHeader
        title="Hộp thư điều phối"
        description="Tin nhắn theo từng chuyến hàng được phân công cho bạn."
        icon={MessageSquare}
      />
      <DistributorChatInbox />
    </div>
  );
}
