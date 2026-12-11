import { Suspense } from "react";
import { WarehouseManager } from "@/features/warehouse/warehouse-manager";

export default function WarehousePortalPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-500">
          Đang tải cổng quản lý kho…
        </div>
      }
    >
      <WarehouseManager />
    </Suspense>
  );
}
