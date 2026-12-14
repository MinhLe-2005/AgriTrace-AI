"use client";

import { Calendar, ExternalLink, Leaf, MapPin, PackageSearch, QrCode, Search, ShieldCheck, Thermometer, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DistributorPageHeader } from "@/components/distributor/distributor-ui";
import type { DistributorProduct } from "@/features/distributor/types";
import { distributorService } from "@/services/distributor.service";

export default function DistributorProductsPage() {
  const [products, setProducts] = useState<DistributorProduct[]>([]);
  const [query, setQuery] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    distributorService
      .getProducts()
      .then((result) => {
        setProducts(result);
        setLoadState("ready");
      })
      .catch(() => setLoadState("error"));
  }, []);

  const visibleProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter(
      (product) =>
        !needle ||
        [product.productName, product.lotCode, product.shipmentCode, product.orderCode, product.sourceWarehouse]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle))
    );
  }, [products, query]);

  return (
    <div className="space-y-6">
      <DistributorPageHeader
        title="Sản Phẩm & Truy Xuất Theo Chuyến"
        description="Danh sách sản phẩm và lô hàng thuộc các chuyến vận chuyển bạn đang phụ trách."
        icon={PackageSearch}
      />

      <section className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-sm text-gray-900">Sản phẩm &amp; Lô hàng đang phân phối</h2>
            <p className="text-xs text-gray-500 mt-1">
              Liên kết trực tiếp từ ShipmentItem của bạn — không hiển thị hàng ngoài phạm vi phân công.
            </p>
          </div>
          <label className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tên SP, mã lô, mã chuyến, đơn..."
              className="w-full sm:w-64 h-9 pl-9 pr-3 rounded-xl border border-gray-200 bg-gray-50 text-xs outline-none focus:bg-white focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10"
            />
          </label>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleProducts.map((product, index) => (
            <article
              key={`${product.shipmentCode}-${product.lotCode}-${product.orderCode}-${index}`}
              className="rounded-2xl border border-gray-200 overflow-hidden bg-white hover:border-amber-200 hover:shadow-sm transition-all"
            >
              <div className="p-4 bg-gradient-to-br from-amber-50/80 to-white flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                    {product.fulfillmentStatus}
                  </span>
                  <h3 className="font-bold text-sm text-gray-900 mt-1.5">{product.productName}</h3>
                </div>
                <span className="inline-flex px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                  {product.cert || product.itemStatus}
                </span>
              </div>
              <div className="p-4 space-y-2 text-[11px] text-gray-600">
                <p className="flex items-center gap-1.5">
                  <Truck size={13} className="text-amber-700" />
                  Chuyến:{" "}
                  {product.shipmentCode ? (
                    <Link
                      href={`/dashboard/distributor/shipments/${encodeURIComponent(product.shipmentCode)}`}
                      className="font-mono font-bold text-amber-800 hover:underline"
                    >
                      {product.shipmentCode}
                    </Link>
                  ) : (
                    "—"
                  )}
                  {product.orderCode && (
                    <>
                      {" · Đơn: "}
                      <Link
                        href={`/dashboard/distributor/orders/${encodeURIComponent(product.orderCode)}`}
                        className="font-mono font-bold text-gray-900 hover:underline"
                      >
                        {product.orderCode}
                      </Link>
                    </>
                  )}
                </p>
                <p className="flex items-center gap-1.5">
                  <MapPin size={13} className="text-amber-700" />
                  Kho nguồn: <strong className="text-gray-800">{product.sourceWarehouse || product.origin || "—"}</strong>
                </p>
                <p className="flex items-center gap-1.5">
                  <Thermometer size={13} className="text-blue-700" />
                  Bảo quản: <strong className="text-blue-800">{product.storageTemperature || "2°C - 5°C"}</strong>
                </p>
                <p className="flex items-center gap-1.5">
                  <Leaf size={13} className="text-emerald-700" />
                  Lô: <strong className="font-mono text-gray-800">{product.lotCode || "—"}</strong>
                  {product.plannedQuantity != null && (
                    <span className="text-gray-500">
                      ({product.plannedQuantity} {product.unit || "kg"})
                    </span>
                  )}
                </p>
                <p className="flex items-center gap-1.5">
                  <Calendar size={13} className="text-gray-500" />
                  HSD: <strong className="text-gray-800">{product.expiryDate || "Theo hồ sơ lô"}</strong>
                </p>
                <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-gray-500">
                    <ShieldCheck size={13} className="inline mr-1 text-emerald-700" />
                    {product.itemStatus}
                  </span>
                  {product.traceabilityUrl ? (
                    <Link
                      href={product.traceabilityUrl}
                      className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:underline"
                    >
                      <QrCode size={13} /> Truy xuất <ExternalLink size={11} />
                    </Link>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>

        {loadState === "error" && (
          <p role="alert" className="p-8 text-center text-sm text-rose-700">
            Không tải được danh sách sản phẩm theo chuyến. Vui lòng thử lại.
          </p>
        )}
        {loadState === "loading" && (
          <p role="status" className="p-8 text-center text-sm text-gray-500">
            Đang tải sản phẩm…
          </p>
        )}
        {loadState === "ready" && visibleProducts.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-500">
            {products.length ? "Không tìm thấy sản phẩm phù hợp." : "Bạn chưa có sản phẩm nào trong các chuyến được phân công."}
          </p>
        )}
      </section>
    </div>
  );
}
