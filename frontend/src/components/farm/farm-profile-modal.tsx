"use client";

import { useEffect, useMemo, useState } from "react";
import { Award, CheckCircle2, MapPin, ShieldCheck, ShoppingBag, Sprout, Star, X } from "lucide-react";
import Image from "next/image";
import { api } from "@/lib/api";
import { catalogService, type ApiProduct } from "@/services/catalog.service";
import { useCartStore } from "@/stores/cart-store";
import { toast } from "@/stores/toast-store";

export type PublicFarmInfo = {
  id?: number;
  code?: string;
  name: string;
  owner?: string;
  province?: string;
  address?: string;
  areaHectares?: number;
  certStandard?: string;
  rating?: number;
  verificationStatus?: string;
};

export type PublicFarmCert = {
  id: number;
  certNumber: string;
  name: string;
  farmCode: string;
  farmName?: string;
  issueDate?: string;
  expiryDate?: string;
  status?: string;
};

export function FarmProfileModal({
  farmName,
  farmCode,
  onClose,
}: {
  farmName: string | null;
  farmCode?: string | null;
  onClose: () => void;
}) {
  const { addItem } = useCartStore();
  const [farm, setFarm] = useState<PublicFarmInfo | null>(null);
  const [certs, setCerts] = useState<PublicFarmCert[]>([]);
  const [farmProducts, setFarmProducts] = useState<ApiProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!farmName && !farmCode) return;
    let cancelled = false;
    setIsLoading(true);
    Promise.all([
      api.get<PublicFarmInfo[]>("/farmer/farms").then((r) => r.data || []).catch(() => []),
      api
        .get<PublicFarmCert[]>("/farmer/certificates", {
          params: farmCode ? { farmCode } : undefined,
        })
        .then((r) => r.data || [])
        .catch(() => []),
      catalogService.getProducts().catch(() => []),
    ])
      .then(([farmsList, certsList, productsList]) => {
        if (cancelled) return;
        const targetLower = (farmName || "").trim().toLowerCase();
        const norm = (s: string) =>
          s
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[đĐ]/g, "d")
            .toLowerCase()
            .trim();
        const targetNorm = norm(farmName || "");
        const codeLower = (farmCode || "").trim().toLowerCase();
        const matched =
          farmsList.find(
            (f) =>
              (codeLower && f.code?.toLowerCase() === codeLower) ||
              (targetLower && f.name?.trim().toLowerCase() === targetLower)
          ) ||
          farmsList.find(
            (f) =>
              targetLower &&
              (f.name?.toLowerCase().includes(targetLower) || targetLower.includes((f.name || "").toLowerCase()))
          ) ||
          farmsList.find((f) => {
            const fnameNorm = norm(f.name || "");
            const provNorm = norm(f.province || "");
            return (
              (provNorm && targetNorm.includes(provNorm)) ||
              (targetNorm.includes("da lat") && fnameNorm.includes("da lat")) ||
              (targetNorm.includes("moc chau") && fnameNorm.includes("moc chau")) ||
              (targetNorm.includes("cao lanh") && fnameNorm.includes("cao lanh"))
            );
          }) ||
          (farmName ? { name: farmName, code: farmCode || undefined } : null);

        setFarm(matched);

        const resolvedCode = matched?.code?.toLowerCase() || codeLower;
        const resolvedName = (matched?.name || farmName || "").trim().toLowerCase();
        setCerts(
          certsList.filter((c) => {
            if (resolvedCode && c.farmCode?.toLowerCase() === resolvedCode) return true;
            if (resolvedName && c.farmName?.toLowerCase().includes(resolvedName)) return true;
            return false;
          })
        );

        const targetKey = norm(matched?.name || farmName || "");
        setFarmProducts(
          (productsList || []).filter((p) => {
            if (p.active === false) return false;
            const pFarm = norm(p.farm || p.origin || "");
            if (!targetKey && !resolvedName) return false;
            return (
              pFarm.includes(resolvedName) ||
              resolvedName.includes(pFarm) ||
              (targetKey.includes("da lat") && pFarm.includes("da lat")) ||
              (targetKey.includes("moc chau") && pFarm.includes("moc chau")) ||
              (targetKey.includes("cao lanh") && pFarm.includes("cao lanh"))
            );
          })
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [farmName, farmCode]);

  const activeCerts = useMemo(
    () => certs.filter((c) => (c.status || "").toUpperCase() !== "EXPIRED"),
    [certs]
  );

  if (!farmName && !farmCode) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-stone-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between bg-[#FBF9F5] sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
              <Sprout size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base sm:text-lg text-[#16261E] truncate">
                  {farm?.name || farmName}
                </h3>
                {farm?.verificationStatus === "APPROVED" && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                    <CheckCircle2 size={11} /> Đã xác minh đối tác
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500">
                Hồ sơ nông trại & chứng nhận chất lượng canh tác
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs">
          {isLoading ? (
            <div className="py-10 text-center text-stone-500">Đang tải hồ sơ nhà vườn...</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
                  <div className="text-[10px] font-semibold text-stone-500 uppercase">Chủ vườn / HTX</div>
                  <div className="font-bold text-stone-900 mt-0.5 truncate">{farm?.owner || "HTX Liên kết"}</div>
                </div>
                <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
                  <div className="text-[10px] font-semibold text-stone-500 uppercase">Quy mô vùng trồng</div>
                  <div className="font-bold text-emerald-800 mt-0.5">
                    {farm?.areaHectares ? `${farm.areaHectares} ha` : "Đạt chuẩn VietGAP"}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
                  <div className="text-[10px] font-semibold text-stone-500 uppercase">Tiêu chuẩn</div>
                  <div className="font-bold text-emerald-800 mt-0.5 truncate">{farm?.certStandard || "VietGAP"}</div>
                </div>
                <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
                  <div className="text-[10px] font-semibold text-stone-500 uppercase">Đánh giá</div>
                  <div className="font-bold text-amber-700 mt-0.5 flex items-center gap-1">
                    <Star size={12} className="fill-amber-400 text-amber-500" />
                    <span>{farm?.rating ?? 5.0} / 5.0</span>
                  </div>
                </div>
              </div>

              {(farm?.address || farm?.province) && (
                <div className="flex items-start gap-2 p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 text-emerald-950">
                  <MapPin size={15} className="text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Địa điểm canh tác: </span>
                    <span>{[farm?.address, farm?.province].filter(Boolean).join(", ")}</span>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <h4 className="font-bold text-sm text-[#16261E] flex items-center gap-1.5">
                  <Award size={15} className="text-emerald-700" />
                  <span>Chứng nhận chất lượng còn hiệu lực ({activeCerts.length})</span>
                </h4>
                {activeCerts.length === 0 ? (
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-stone-500 flex items-center gap-2">
                    <ShieldCheck size={14} className="text-emerald-700" />
                    <span>Vườn áp dụng tiêu chuẩn {farm?.certStandard || "VietGAP / GlobalGAP"} kiểm định định kỳ.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeCerts.map((c) => (
                      <div key={c.id} className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-1">
                        <div className="font-bold text-emerald-950">{c.name}</div>
                        <div className="font-mono text-[11px] text-emerald-800">Số GCN: {c.certNumber}</div>
                        {c.expiryDate && <div className="text-[11px] text-stone-500">Hạn hiệu lực: {c.expiryDate}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <h4 className="font-bold text-sm text-[#16261E] flex items-center gap-1.5">
                  <ShoppingBag size={15} className="text-emerald-700" />
                  <span>Nông sản đang bán từ vườn ({farmProducts.length})</span>
                </h4>
                {farmProducts.length === 0 ? (
                  <p className="text-stone-500">Hiện chưa có sản phẩm đang mở bán từ nhà vườn này.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {farmProducts.slice(0, 6).map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-stone-200 hover:border-emerald-300 bg-white"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-stone-100 shrink-0">
                            <Image
                              src={p.image || "/images/products/xa-lach.jpg"}
                              alt={p.name}
                              fill
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-stone-900 truncate">{p.name}</div>
                            <div className="text-[11px] text-emerald-800 font-mono font-bold">
                              {p.price.toLocaleString("vi-VN")} đ / {p.unit}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={p.stockLeft <= 0}
                          onClick={() => {
                            addItem(
                              {
                                id: p.id,
                                name: p.name,
                                price: p.price,
                                unit: p.unit,
                                farm: p.farm || p.origin,
                                cert: p.cert,
                                image: p.image,
                                batchCode: p.batchCode,
                              },
                              1
                            );
                            toast.success(`Đã thêm ${p.name} vào giỏ hàng.`);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#166534] hover:bg-[#14532D] disabled:bg-stone-200 text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        >
                          {p.stockLeft > 0 ? "+ Giỏ" : "Hết"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
