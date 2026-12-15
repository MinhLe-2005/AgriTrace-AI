"use client";

import { MessageSquare, Truck, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { DistributorPageHeader } from "@/components/distributor/distributor-ui";
import { AdminTransportChatPanel } from "@/features/distributor/AdminTransportChatPanel";
import { DistributorCustomerMessagesPanel } from "@/features/distributor/DistributorCustomerMessagesPanel";
import { cn } from "@/utils/cn";

function DistributorMessagesContent() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const orderParam = searchParams.get("order");

  const [activeTab, setActiveTab] = useState<"customers" | "transport">(
    tabParam === "transport" ? "transport" : "customers"
  );
  const [customerUnreadCount, setCustomerUnreadCount] = useState(0);

  useEffect(() => {
    if (tabParam === "transport") {
      setActiveTab("transport");
    } else if (tabParam === "customers" || orderParam) {
      setActiveTab("customers");
    }
  }, [tabParam, orderParam]);

  return (
    <div className="space-y-5">
      <DistributorPageHeader
        title="Hộp thư giao nhận & điều phối"
        description="Nhắn tin 2 chiều trực tiếp với Khách hàng theo từng đơn và trao đổi điều phối chuyến hàng với Kho / Admin."
        icon={MessageSquare}
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("customers")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer",
            activeTab === "customers"
              ? "bg-blue-700 text-white shadow-xs"
              : "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50"
          )}
        >
          <Users size={14} />
          <span>Khách hàng (Giao nhận)</span>
          {customerUnreadCount > 0 && (
            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
              {customerUnreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("transport")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer",
            activeTab === "transport"
              ? "bg-amber-600 text-white shadow-xs"
              : "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50"
          )}
        >
          <Truck size={14} />
          <span>Điều phối Kho &amp; Admin (Chuyến hàng)</span>
        </button>
      </div>

      {activeTab === "customers" ? (
        <DistributorCustomerMessagesPanel
          initialOrderCode={orderParam || undefined}
          onUnreadCountChange={setCustomerUnreadCount}
        />
      ) : (
        <AdminTransportChatPanel />
      )}
    </div>
  );
}

export default function DistributorMessagesPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-gray-500">Đang tải hộp thư...</div>}>
      <DistributorMessagesContent />
    </Suspense>
  );
}
