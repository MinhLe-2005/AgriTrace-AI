"use client";

import { MessageSquare } from "lucide-react";

import { DistributorPageHeader } from "@/components/distributor/distributor-ui";
import { AdminTransportChatPanel } from "@/features/distributor/AdminTransportChatPanel";

export default function DistributorMessagesPage() {
  return (
    <div className="space-y-5">
      <DistributorPageHeader
        title="Hộp thư điều phối"
        description="Trao đổi điều phối thời gian thực theo từng chuyến hàng giữa Kho, Admin và Nhà phân phối."
        icon={MessageSquare}
      />
      <AdminTransportChatPanel />
    </div>
  );
}
