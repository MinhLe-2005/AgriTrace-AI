"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Droplets,
  ExternalLink,
  LayoutDashboard,
  Leaf,
  MapPin,
  PackageCheck,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Thermometer,
  Truck,
  Warehouse,
  X,
} from "lucide-react";
import { LotQrReader, readLotCode } from "@/components/ui/lot-qr-reader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { ApiProduct, catalogService } from "@/services/catalog.service";
import { farmerService } from "@/services/farmer.service";
import { QrLabelModal } from "@/features/farmer/qr-label-modal";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

type Measurement = {
  temperatureC: number;
  humidityPercent: number;
  recordedAt: string;
  simulated: boolean;
};

type TrackingEvent = {
  temperatureC: number | null;
  humidityPercent: number | null;
  status: string;
  timestamp: string;
};

type Chain = {
  batchCode: string;
  productName: string | null;
  source: string;
  farm: {
    name: string | null;
    location: string | null;
    certification: string | null;
    cultivation: string | null;
  };
  harvest: {
    harvestDate: string | null;
    expiryDate: string | null;
    qualityResult?: string | null;
  };
  warehouse: {
    stops: {
      warehouseId: string;
      warehouseName: string;
      location: string | null;
      receivedAt: string;
      targetTemperatureC: number | null;
      quantityKg: number | null;
      measurement: Measurement | null;
    }[];
  };
  shipments: {
    shipmentCode: string;
    status: string;
    quantityKg: number | null;
    dispatchTime: string | null;
    estimatedArrival: string | null;
    actualArrival: string | null;
    trackingEvents: TrackingEvent[];
  }[];
  delivery: {
    receivedAt: string | null;
  } | null;
  timeline: {
    stage: string;
    title: string;
    description: string | null;
    location: string | null;
    temperatureC: number | null;
    timestamp: string | null;
  }[];
};

const SHIPMENT_STATUS_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  PREPARING: {
    label: "Đang chuẩn bị",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  IN_TRANSIT: {
    label: "Đang vận chuyển",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  DELIVERED: {
    label: "Đã giao hàng",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  RECEIVED: {
    label: "Đã tiếp nhận",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
  },
  CANCELLED: {
    label: "Đã hủy",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
  },
  ON_SCHEDULE: {
    label: "Đúng lịch trình",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  DELAYED: {
    label: "Chậm tiến độ",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  INCIDENT: {
    label: "Có sự cố",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
  },
};

const STAGE_META: Record<
  string,
  { label: string; dotClass: string; badgeClass: string }
> = {
  FARM: {
    label: "Nông trại",
    dotClass: "bg-emerald-600",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  HARVEST: {
    label: "Thu hoạch",
    dotClass: "bg-lime-600",
    badgeClass: "bg-lime-50 text-lime-800 border-lime-200",
  },
  WAREHOUSE_IN: {
    label: "Nhập kho",
    dotClass: "bg-teal-600",
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
  },
  WAREHOUSE_OUT: {
    label: "Xuất kho",
    dotClass: "bg-sky-600",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  DISPATCH: {
    label: "Khởi hành",
    dotClass: "bg-sky-600",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  TRANSFER: {
    label: "Chuyển kho",
    dotClass: "bg-cyan-600",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
  },
  SHIPPING: {
    label: "Vận chuyển",
    dotClass: "bg-indigo-600",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
  DELIVERED: {
    label: "Đã giao",
    dotClass: "bg-emerald-700",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
  },
};

const when = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

function formatDateText(raw?: string | null) {
  if (!raw) return "Chưa ghi nhận";
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : raw;
}

function normalizeText(value?: string | null) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

function findMatchingProduct(
  products: ApiProduct[] | undefined,
  batchCode?: string | null,
  productName?: string | null
): ApiProduct | undefined {
  if (!products?.length) return undefined;
  const code = (batchCode ?? "").trim().toUpperCase();
  if (code) {
    const byBatch = products.find(
      (p) => (p.batchCode ?? "").trim().toUpperCase() === code
    );
    if (byBatch) return byBatch;
  }
  const target = normalizeText(productName);
  if (!target) return undefined;
  const exact = products.find((p) => normalizeText(p.name) === target);
  if (exact) return exact;
  const words = target.split(/\s+/).filter((w) => w.length >= 2);
  let best: ApiProduct | undefined;
  let bestScore = 0;
  for (const p of products) {
    const pName = normalizeText(p.name);
    if (!pName) continue;
    let score = 0;
    for (const w of words) {
      if (pName.includes(w)) score++;
    }
    if (score >= 2 && score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

function getExpiryBadge(raw?: string | null) {
  if (!raw) return null;
  const cleaned = raw.trim();
  let iso = "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) iso = cleaned;
  else {
    const vn = cleaned.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (vn) iso = `${vn[3]}-${vn[2]}-${vn[1]}`;
  }
  if (!iso) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const p = (t: string) => parts.find((i) => i.type === t)?.value ?? "";
  const todayIso = `${p("year")}-${p("month")}-${p("day")}`;
  const diffDays = Math.round(
    (Date.parse(iso) - Date.parse(todayIso)) / 86400000
  );
  if (diffDays < 0)
    return {
      label: "Đã hết hạn",
      cls: "bg-rose-500/20 text-rose-100 border-rose-300/40",
    };
  if (diffDays <= 3)
    return {
      label: diffDays === 0 ? "Hết hạn hôm nay" : `Còn ${diffDays} ngày`,
      cls: "bg-amber-400/25 text-amber-100 border-amber-300/40",
    };
  return {
    label: `Còn hạn (${diffDays} ngày)`,
    cls: "bg-emerald-400/20 text-emerald-100 border-emerald-300/40",
  };
}

function TracePage() {
  const params = useSearchParams();
  const paramCode = params.get("batch") || params.get("lot") || "";
  const [input, setInput] = useState(paramCode);
  const [code, setCode] = useState(readLotCode(paramCode));
  const [invalid, setInvalid] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [copied, setCopied] = useState(false);
  const roles = useAuthStore((s) => s.user?.roles);
  const normalizedRoles = useMemo(
    () =>
      new Set(
        (roles ?? []).map((r) => r.replace(/^ROLE_/i, "").toUpperCase())
      ),
    [roles]
  );
  const isFarmer = normalizedRoles.has("FARMER");
  const isWarehouse = normalizedRoles.has("WAREHOUSE");
  const isDistributor = normalizedRoles.has("DISTRIBUTOR");
  const isAdmin = normalizedRoles.has("ADMIN");
  const isOperator = isFarmer || isWarehouse || isDistributor || isAdmin;
  const canPrintQrLabel = isFarmer || isWarehouse || isAdmin;

  const lookup = (raw: string) => {
    const value = readLotCode(raw);
    setInput(value || raw);
    setCode(value);
    setInvalid(!value);
    setPrinting(false);
  };

  useEffect(() => {
    setInput(paramCode);
    setCode(readLotCode(paramCode));
    setInvalid(!!paramCode && !readLotCode(paramCode));
    setPrinting(false);
  }, [paramCode]);

  const records = useQuery({
    queryKey: ["trace-records"],
    queryFn: catalogService.getAllTraceability,
    retry: 2,
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
  });

  const productsQuery = useQuery({
    queryKey: ["trace-products"],
    queryFn: () => catalogService.getProducts(),
    staleTime: 60_000,
  });

  const visibleSuggestions = useMemo(() => {
    const list = records.data ?? [];
    const filtered = isOperator
      ? list
      : list.filter(
          (r) =>
            !/^(TEST|DEMO)-/i.test(r.batchCode) && !/-DEMO-/i.test(r.batchCode)
        );
    const seen = new Set<string>();
    return filtered
      .filter((r) => {
        const key = r.batchCode.toUpperCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 6);
  }, [records.data, isOperator]);

  const query = useQuery({
    queryKey: ["public-chain", code],
    enabled: !!code,
    retry: false,
    refetchInterval: 8_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) =>
      (
        await api.get<Chain>(
          "/traceability/" + encodeURIComponent(code) + "/chain",
          { signal }
        )
      ).data,
  });

  const data = query.data;
  const matchedProduct = useMemo(
    () =>
      findMatchingProduct(
        productsQuery.data,
        data?.batchCode,
        data?.productName
      ),
    [productsQuery.data, data?.batchCode, data?.productName]
  );
  const logs = useQuery({
    queryKey: ["trace-logs", data?.batchCode],
    enabled: !!data,
    queryFn: () => farmerService.getLogs({ batchCode: data!.batchCode }),
    retry: false,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
  });

  const tab = params.get("tab");
  useEffect(() => {
    if (data && (tab === "cert" || tab === "log"))
      document
        .getElementById(tab === "cert" ? "cert-inspection" : "farming-log")
        ?.scrollIntoView({ behavior: "smooth" });
  }, [tab, data]);

  const handleCopyShareLink = async () => {
    if (!data || typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/traceability?batch=${encodeURIComponent(data.batchCode)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success("Đã sao chép liên kết truy xuất lô " + data.batchCode);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Không thể sao chép liên kết.");
    }
  };

  const expiryStatus = data ? getExpiryBadge(data.harvest.expiryDate) : null;
  const displayProductName =
    data?.productName || matchedProduct?.name || "Sản phẩm nông sản";
  const displayFarmName = data?.farm.name || matchedProduct?.farm || null;
  const displayFarmLocation =
    data?.farm.location || matchedProduct?.origin || null;
  const displayCert =
    data?.farm.certification || matchedProduct?.cert || null;
  const displayCultivation =
    data?.farm.cultivation || matchedProduct?.cultivation || null;
  const displayHarvestDate =
    data?.harvest.harvestDate || matchedProduct?.harvest || null;

  const hasFarm = Boolean(displayFarmName || displayHarvestDate);
  const hasWarehouse = Boolean(data?.warehouse.stops.length);
  const hasShipment = Boolean(data?.shipments.length);
  const hasDelivery = Boolean(
    data?.delivery?.receivedAt ||
      data?.shipments.some(
        (s) => s.status === "DELIVERED" || s.status === "RECEIVED"
      )
  );

  const journeySteps = [
    {
      label: "Nông trại & Thu hoạch",
      done: hasFarm,
      icon: Sprout,
    },
    {
      label: "Kho lạnh bảo quản",
      done: hasWarehouse,
      icon: Warehouse,
    },
    {
      label: "Vận chuyển lạnh",
      done: hasShipment,
      icon: Truck,
    },
    {
      label: "Giao hàng & Tiếp nhận",
      done: hasDelivery,
      icon: PackageCheck,
    },
  ];

  return (
    <div className="biophilic-mesh min-h-screen px-4 py-8 sm:px-6 sm:py-10">
      <main className="mx-auto max-w-5xl space-y-6">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-xs text-muted-foreground"
        >
          <Link href="/" className="transition-colors hover:text-primary">
            Trang chủ
          </Link>
          <span>/</span>
          <span className="font-semibold text-foreground">
            Truy xuất nguồn gốc
          </span>
        </nav>

        {/* Page Hero Header */}
        <div className="space-y-2.5 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Hồ sơ minh bạch từ nông trại tới bàn ăn</span>
            </span>
            {isOperator && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
                <LayoutDashboard size={13} aria-hidden="true" />
                <span>Chế độ Vận hành &amp; Quản trị</span>
              </span>
            )}
          </div>
          <h1 className="font-serif-display flex items-center justify-center gap-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            <QrCode className="text-primary" size={30} aria-hidden="true" />
            <span>Truy Xuất Nguồn Gốc Lô Nông Sản</span>
          </h1>
          <p className="mx-auto max-w-2xl text-sm text-muted-foreground">
            {isOperator
              ? "Kiểm tra đầy đủ hồ sơ thu hoạch, tồn kho lạnh, số đo cảm biến, chuyến xe bàn giao và in tem nhãn QR."
              : "Nhập hoặc quét mã QR trên tem nhãn để kiểm tra nông trại sản xuất, chứng nhận an toàn, điều kiện bảo quản lạnh và hành trình giao hàng."}
          </p>
        </div>

        {/* Search & QR Scanner Card */}
        <section className="bento-card space-y-4 p-5 sm:p-6">
          <form
            className="flex flex-col gap-2.5 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              lookup(input);
            }}
          >
            <div className="relative flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Mã lô"
                placeholder="Nhập mã lô trên tem (VD: CX-2026-67, BS-2026-62...)"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (invalid) setInvalid(false);
                }}
                className="h-11 rounded-xl pl-10 pr-9 text-sm font-semibold tracking-wide"
                required
              />
              {input && (
                <button
                  type="button"
                  aria-label="Xóa mã lô đang nhập"
                  onClick={() => {
                    setInput("");
                    setCode("");
                    setInvalid(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X size={15} />
                </button>
              )}
            </div>
            <Button type="submit" className="h-11 rounded-xl px-6 font-semibold">
              <Search size={16} aria-hidden="true" />
              Tra cứu lô
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5">
            <LotQrReader onCode={lookup} />
            <span className="text-xs text-muted-foreground">
              Quét trực tiếp mã QR trên bao bì hoặc chọn ảnh tem từ thiết bị
            </span>
          </div>

          {visibleSuggestions.length > 0 && (
            <div className="space-y-2 border-t border-border/60 pt-3.5">
              <p className="text-xs font-semibold text-muted-foreground">
                Lô gợi ý tra cứu nhanh
              </p>
              <div className="flex flex-wrap gap-2">
                {visibleSuggestions.map((r) => {
                  const active =
                    code.toLowerCase() === r.batchCode.toLowerCase();
                  const thumb = findMatchingProduct(
                    productsQuery.data,
                    r.batchCode,
                    r.productName
                  )?.image;
                  return (
                    <button
                      type="button"
                      key={r.batchCode}
                      onClick={() => lookup(r.batchCode)}
                      className={
                        "inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-all " +
                        (active
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-surface/80 text-foreground hover:border-emerald-300 hover:bg-emerald-50")
                      }
                    >
                      {thumb && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb}
                          alt={r.productName || r.batchCode}
                          className="size-6 shrink-0 rounded-md object-cover bg-white"
                        />
                      )}
                      <span className="font-bold tracking-wide tabular-nums">
                        {r.batchCode}
                      </span>
                      {r.productName && (
                        <span
                          className={
                            "max-w-[140px] truncate font-normal " +
                            (active
                              ? "text-emerald-100"
                              : "text-muted-foreground")
                          }
                        >
                          · {r.productName}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {invalid && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800"
            >
              <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
              Mã lô không hợp lệ. Vui lòng kiểm tra lại ký tự trên tem.
            </p>
          )}

          {query.isError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
                {axios.isAxiosError(query.error) &&
                query.error.response?.status === 404
                  ? `Không tìm thấy hồ sơ truy xuất cho mã lô "${code}".`
                  : "Chưa tải được hồ sơ lô. Vui lòng thử lại."}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => query.refetch()}
              >
                Thử lại
              </Button>
            </div>
          )}
        </section>

        {/* Loading Skeleton */}
        {code && query.isPending && (
          <div role="status" className="space-y-4">
            <p className="sr-only">Đang tra cứu lô…</p>
            <div className="h-36 animate-pulse rounded-2xl bg-emerald-900/15" />
            <div className="grid gap-4 md:grid-cols-2">
              <div className="h-44 animate-pulse rounded-2xl bg-white/80" />
              <div className="h-44 animate-pulse rounded-2xl bg-white/80" />
            </div>
          </div>
        )}

        {/* Empty Initial State: Visual Product Batch Showcase + 3-Step Guide */}
        {!code && !invalid && (
          <div className="space-y-5">
            {visibleSuggestions.length > 0 ? (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Nông sản sẵn sàng tra cứu
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    Chọn 1 lô để xem ảnh nông sản, chứng nhận và hành trình lạnh
                  </span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleSuggestions.map((r) => {
                    const prod = findMatchingProduct(
                      productsQuery.data,
                      r.batchCode,
                      r.productName
                    );
                    return (
                      <button
                        type="button"
                        key={r.batchCode}
                        onClick={() => lookup(r.batchCode)}
                        className="bento-card group flex flex-col overflow-hidden text-left transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md"
                      >
                        <div className="relative h-36 w-full overflow-hidden bg-emerald-50">
                          {prod?.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={prod.image}
                              alt={r.productName || r.batchCode}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-emerald-700/40">
                              <Leaf size={36} aria-hidden="true" />
                            </div>
                          )}
                          <span className="absolute left-3 top-3 rounded-lg bg-emerald-950/85 px-2.5 py-1 text-[11px] font-bold tracking-wide text-white backdrop-blur-sm">
                            {r.batchCode}
                          </span>
                          {r.certType && (
                            <span className="absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 shadow-sm">
                              {r.certType}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                          <div>
                            <h3 className="line-clamp-1 text-sm font-semibold text-foreground group-hover:text-primary">
                              {r.productName || r.batchCode}
                            </h3>
                            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                              {r.farmName || "Nông trại đối tác AgriTrace"}
                            </p>
                          </div>
                          <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-xs">
                            <span className="text-muted-foreground">
                              Thu hoạch: {formatDateText(r.harvestDate)}
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold text-primary">
                              Xem QR
                              <ArrowRight size={12} aria-hidden="true" />
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : (
              <section className="bento-card grid gap-4 p-5 text-center sm:grid-cols-3 sm:text-left">
                <div className="space-y-1.5 rounded-xl bg-surface/70 p-4">
                  <Sprout className="text-primary" size={20} />
                  <h2 className="text-sm font-semibold text-foreground">
                    1. Nguồn gốc &amp; Canh tác
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Hiển thị nông trại sản xuất, chứng nhận VietGAP/GlobalGAP,
                    ngày thu hoạch và nhật ký chăm sóc có minh chứng.
                  </p>
                </div>
                <div className="space-y-1.5 rounded-xl bg-surface/70 p-4">
                  <Thermometer className="text-teal-700" size={20} />
                  <h2 className="text-sm font-semibold text-foreground">
                    2. Bảo quản chuỗi lạnh
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {isOperator
                      ? "Theo dõi thời điểm nhập kho, tồn kho thực tế và số đo nhiệt độ, độ ẩm kho trong suốt thời gian lưu lô."
                      : "Xác thực nông sản được bảo quản đúng nhiệt độ tiêu chuẩn chuỗi lạnh để giữ độ tươi ngon và an toàn thực phẩm."}
                  </p>
                </div>
                <div className="space-y-1.5 rounded-xl bg-surface/70 p-4">
                  <Truck className="text-sky-700" size={20} />
                  <h2 className="text-sm font-semibold text-foreground">
                    3. Vận chuyển &amp; Giao nhận
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {isOperator
                      ? "Xác thực các chuyến xe lạnh đã nhận bàn giao, nhật ký nhiệt độ hành trình và thời điểm giao hàng."
                      : "Theo dõi hành trình xe lạnh giao hàng và xác nhận điểm bán tiếp nhận lô nông sản."}
                  </p>
                </div>
              </section>
            )}
          </div>
        )}

        {/* Traceability Result */}
        {data && (
          <article className="space-y-5">
            {/* Hero Result Banner */}
            <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 p-6 text-white shadow-lg sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  {matchedProduct?.image && (
                    <div className="size-20 shrink-0 overflow-hidden rounded-2xl border-2 border-white/25 bg-white shadow-md sm:size-24">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={matchedProduct.image}
                        alt={data.productName || data.batchCode}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg border border-white/25 bg-white/12 px-3 py-1 text-xs font-bold tracking-wider tabular-nums text-emerald-50">
                        Lô #{data.batchCode}
                      </span>
                      {data.source === "LEGACY_RECORD" ? (
                        <span className="rounded-full border border-amber-300/40 bg-amber-400/20 px-2.5 py-0.5 text-xs font-medium text-amber-100">
                          {isOperator
                            ? "Hồ sơ lưu trữ"
                            : "Hồ sơ công bố nông sản"}
                        </span>
                      ) : data.source === "PRODUCT_CATALOG" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/35 bg-emerald-400/20 px-2.5 py-0.5 text-xs font-medium text-emerald-50">
                          <CheckCircle2 size={12} />
                          {isOperator
                            ? "Hồ sơ sản phẩm"
                            : "Sản phẩm đạt chuẩn nguồn gốc"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/35 bg-emerald-400/20 px-2.5 py-0.5 text-xs font-medium text-emerald-50">
                          <CheckCircle2 size={12} />
                          {isOperator
                            ? "Dữ liệu vận hành thực tế"
                            : "Đã xác thực nguồn gốc"}
                        </span>
                      )}
                      {expiryStatus && (
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${expiryStatus.cls}`}
                        >
                          {expiryStatus.label}
                        </span>
                      )}
                    </div>
                    <h2 className="font-serif-display text-2xl font-bold tracking-tight sm:text-3xl">
                      {displayProductName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-emerald-100/85">
                      <span>
                        {displayFarmName || "Nông trại đối tác AgriTrace"}
                        {displayFarmLocation
                          ? ` · ${displayFarmLocation}`
                          : ""}
                      </span>
                      {!isOperator && matchedProduct && (
                        <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white">
                          {matchedProduct.price.toLocaleString("vi-VN")} đ /{" "}
                          {matchedProduct.unit}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      query.refetch();
                      logs.refetch();
                    }}
                    title="Tự động đồng bộ mỗi 8 giây hoặc bấm để làm mới ngay"
                    className="rounded-xl border-white/20 bg-white/10 text-white hover:bg-white/20"
                  >
                    <RefreshCw
                      size={13}
                      className={query.isFetching ? "animate-spin" : ""}
                    />
                    <span>Đồng bộ trực tiếp</span>
                  </Button>
                  {!isOperator && matchedProduct && (
                    <Link
                      href={`/products?detail=${encodeURIComponent(matchedProduct.id)}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-emerald-950 shadow-sm transition-colors hover:bg-emerald-50"
                    >
                      <ShoppingBag size={14} />
                      Xem &amp; Đặt mua
                    </Link>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleCopyShareLink}
                    className="rounded-xl border-white/20 bg-white/10 text-white hover:bg-white/20"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "Đã sao chép" : "Sao chép link"}
                  </Button>
                  {canPrintQrLabel &&
                    data.productName &&
                    data.farm.certification &&
                    data.farm.name && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setPrinting(true)}
                        className="rounded-xl border-0 bg-white !text-emerald-950 hover:bg-emerald-50"
                      >
                        <Printer size={14} />
                        In tem QR
                      </Button>
                    )}
                </div>
              </div>

              {/* 4-Stage Progress Stepper */}
              <div className="mt-6 grid grid-cols-2 gap-2.5 border-t border-white/15 pt-5 sm:grid-cols-4">
                {journeySteps.map((step) => {
                  const Icon = step.icon;
                  return (
                    <div
                      key={step.label}
                      className={
                        "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition-colors " +
                        (step.done
                          ? "border-emerald-300/40 bg-white/15 text-white shadow-sm"
                          : "border-white/15 bg-black/15 text-emerald-100/75")
                      }
                    >
                      <span
                        className={
                          "flex size-7 shrink-0 items-center justify-center rounded-lg " +
                          (step.done
                            ? "bg-emerald-400/30 text-emerald-100"
                            : "bg-white/10 text-emerald-100/60")
                        }
                      >
                        <Icon size={15} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{step.label}</p>
                        <p className="text-[11px] opacity-85">
                          {step.done
                            ? "Đã ghi nhận"
                            : isOperator
                              ? "Chưa có dữ liệu"
                              : "Đang cập nhật"}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </header>

            {/* Main Bento Grid: Farm + Warehouse (paired cleanly, no blank card for customer when un-warehoused) */}
            <div
              className={`grid gap-5 ${isOperator || hasWarehouse ? "lg:grid-cols-2" : ""}`}
            >
              {/* Farm & Harvest Card */}
              <section
                className="bento-card space-y-4 p-5 sm:p-6"
                id="cert-inspection"
              >
                <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                      <Leaf size={18} aria-hidden="true" />
                    </span>
                    <h3 className="text-lg font-semibold text-foreground">
                      Nông trại & Thu hoạch
                    </h3>
                  </div>
                  {displayCert && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      <Award size={13} aria-hidden="true" />
                      {displayCert}
                    </span>
                  )}
                </div>

                <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-xl bg-surface/70 p-3 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">
                      Đơn vị sản xuất
                    </dt>
                    <dd className="mt-0.5 font-semibold text-foreground">
                      {displayFarmName || "Chưa ghi nhận nông trại"}
                    </dd>
                    {displayFarmLocation && (
                      <dd className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin size={12} aria-hidden="true" />
                        <span>{displayFarmLocation}</span>
                      </dd>
                    )}
                  </div>

                  <div
                    className={`rounded-xl bg-surface/70 p-3 ${
                      !isOperator && !data.harvest.expiryDate ? "sm:col-span-2" : ""
                    }`}
                  >
                    <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Calendar size={12} aria-hidden="true" />
                      Thu hoạch
                    </dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {formatDateText(displayHarvestDate)}
                    </dd>
                  </div>

                  {(isOperator || Boolean(data.harvest.expiryDate)) && (
                    <div className="rounded-xl bg-surface/70 p-3">
                      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock size={12} aria-hidden="true" />
                        Hạn sử dụng
                      </dt>
                      <dd className="mt-1 font-semibold text-foreground">
                        {formatDateText(data.harvest.expiryDate)}
                      </dd>
                    </div>
                  )}

                  <div className="rounded-xl bg-surface/70 p-3 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">
                      Chứng nhận theo hồ sơ
                    </dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {displayCert || "Chưa ghi nhận"}
                    </dd>
                    {displayCultivation && (
                      <dd className="mt-1.5 border-t border-border/60 pt-1.5 text-xs text-muted-foreground">
                        Phương thức canh tác: {displayCultivation}
                      </dd>
                    )}
                  </div>
                  {(matchedProduct?.temperature || matchedProduct?.packaging) && (
                    <div className="rounded-xl bg-emerald-50/60 p-3 sm:col-span-2">
                      <dt className="flex items-center gap-1 text-xs font-medium text-emerald-900">
                        <Thermometer size={12} aria-hidden="true" />
                        Hướng dẫn bảo quản &amp; quy cách
                      </dt>
                      {matchedProduct.temperature && (
                        <dd className="mt-0.5 text-sm font-medium text-foreground">
                          {matchedProduct.temperature}
                        </dd>
                      )}
                      {matchedProduct.packaging && (
                        <dd className="mt-1 text-xs text-muted-foreground">
                          Quy cách: {matchedProduct.packaging}
                        </dd>
                      )}
                    </div>
                  )}
                </dl>
              </section>

              {/* Warehouse Cold-Chain Card */}
              {(isOperator || hasWarehouse) && (
                <section className="bento-card space-y-4 p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                        <Warehouse size={18} aria-hidden="true" />
                      </span>
                      <h3 className="text-lg font-semibold text-foreground">
                        {isOperator ? "Lịch sử nhập kho" : "Bảo quản kho lạnh"}
                      </h3>
                    </div>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {isOperator
                        ? `${data.warehouse.stops.length} điểm kho`
                        : "Đạt chuẩn lạnh"}
                    </span>
                  </div>

                  {!data.warehouse.stops.length ? (
                    <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-center text-sm text-muted-foreground">
                      Chưa ghi nhận nhập kho.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {data.warehouse.stops.map((s, idx) => (
                        <div
                          key={`${s.warehouseId}-${idx}`}
                          className="space-y-2.5 rounded-xl border border-border/80 bg-surface/50 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <strong className="text-sm font-semibold text-foreground">
                                {s.warehouseName}
                              </strong>
                              {s.location && (
                                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                                  <MapPin size={12} aria-hidden="true" />
                                  <span>{s.location}</span>
                                </p>
                              )}
                            </div>
                            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                              {isOperator
                                ? s.quantityKg != null
                                  ? `Tồn: ${s.quantityKg.toLocaleString("vi-VN")} kg`
                                  : "Đang lưu kho"
                                : s.targetTemperatureC != null
                                  ? `Chuẩn lạnh ${s.targetTemperatureC} °C`
                                  : "Đạt chuẩn bảo quản"}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span>
                              {isOperator ? "Nhập lần đầu" : "Nhập kho lạnh"}:{" "}
                              {when(s.receivedAt)}
                            </span>
                            {s.targetTemperatureC != null && (
                              <span>
                                Nhiệt độ mục tiêu: {s.targetTemperatureC} °C
                              </span>
                            )}
                          </div>

                          {s.measurement ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200/70 bg-white px-3 py-2 text-xs">
                              <div className="flex flex-wrap items-center gap-3 font-medium text-foreground">
                                <span className="inline-flex items-center gap-1 text-teal-800">
                                  <Thermometer size={13} aria-hidden="true" />
                                  {s.measurement.temperatureC} °C
                                </span>
                                <span className="inline-flex items-center gap-1 text-sky-800">
                                  <Droplets size={13} aria-hidden="true" />
                                  {s.measurement.humidityPercent}%
                                </span>
                                <span className="text-muted-foreground">
                                  Lúc {when(s.measurement.recordedAt)}
                                </span>
                              </div>
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                                Cảm biến kho lạnh
                              </span>
                            </div>
                          ) : (
                            <p className="rounded-lg bg-white/80 px-3 py-2 text-xs text-muted-foreground">
                              {isOperator
                                ? "Chưa có số đo đại diện cả kho trong thời gian lưu lô."
                                : s.targetTemperatureC != null
                                  ? `Bảo quản khép kín tại kho lạnh tiêu chuẩn ${s.targetTemperatureC} °C.`
                                  : "Bảo quản theo quy trình kho lạnh tiêu chuẩn."}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Shipments & Cold-chain Tracking (always for operators; shown to customers when shipments exist) */}
            {(isOperator || hasShipment) && (
              <section className="bento-card space-y-4 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                      <Truck size={18} aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        {isOperator
                          ? "Chuyến đã nhận bàn giao"
                          : "Hành trình vận chuyển lạnh"}
                      </h3>
                      {data.delivery?.receivedAt && (
                        <p className="text-xs text-emerald-700">
                          {isOperator
                            ? "Tiếp nhận gần nhất"
                            : "Đã giao nhận tại điểm bán"}
                          : {when(data.delivery.receivedAt)}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    {data.shipments.length} chuyến
                  </span>
                </div>

                {!data.shipments.length ? (
                  <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-center text-sm text-muted-foreground">
                    Chưa ghi nhận bàn giao lô cho chuyến.
                  </div>
                ) : (
                  <div
                    className={`grid gap-4 ${data.shipments.length > 1 ? "md:grid-cols-2" : ""}`}
                  >
                    {data.shipments.map((s) => {
                      const statusMeta = SHIPMENT_STATUS_META[s.status] ?? {
                        label: s.status,
                        badgeClass:
                          "bg-slate-100 text-slate-700 border-slate-200",
                      };
                      const latestTemp =
                        s.trackingEvents
                          ?.slice()
                          .reverse()
                          .find((ev) => ev.temperatureC != null)
                          ?.temperatureC ?? null;
                      return (
                        <div
                          key={s.shipmentCode}
                          className="space-y-3 rounded-xl border border-border/80 bg-surface/50 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold tracking-wide tabular-nums text-foreground">
                              {isOperator
                                ? s.shipmentCode
                                : `Chuyến xe lạnh · ${s.shipmentCode}`}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-lg bg-white p-2.5">
                              <span className="block text-muted-foreground">
                                {isOperator
                                  ? "Sản lượng bàn giao"
                                  : "Nhiệt độ vận chuyển"}
                              </span>
                              <strong className="text-sm text-foreground">
                                {isOperator
                                  ? s.quantityKg != null
                                    ? `${s.quantityKg.toLocaleString("vi-VN")} kg`
                                    : "Theo chuyến xe"
                                  : latestTemp != null
                                    ? `${latestTemp} °C (Xe lạnh)`
                                    : "Xe lạnh chuyên dụng"}
                              </strong>
                            </div>
                            <div className="rounded-lg bg-white p-2.5">
                              <span className="block text-muted-foreground">
                                {s.actualArrival
                                  ? "Đến nơi thực tế"
                                  : s.estimatedArrival
                                    ? "Dự kiến đến"
                                    : "Xuất phát"}
                              </span>
                              <strong className="text-xs font-semibold text-foreground">
                                {s.actualArrival
                                  ? when(s.actualArrival)
                                  : s.estimatedArrival
                                    ? when(s.estimatedArrival)
                                    : s.dispatchTime
                                      ? when(s.dispatchTime)
                                      : "Chưa cập nhật"}
                              </strong>
                            </div>
                          </div>

                        {s.trackingEvents?.length > 0 && (
                          <div className="space-y-1.5 border-t border-border/60 pt-2.5">
                            <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                              <Activity size={12} aria-hidden="true" />
                              Giám sát hành trình ({s.trackingEvents.length}{" "}
                              mốc)
                            </p>
                            <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1 text-xs">
                              {s.trackingEvents.map((ev, idx) => {
                                const evMeta =
                                  SHIPMENT_STATUS_META[ev.status] ?? null;
                                return (
                                  <li
                                    key={idx}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5"
                                  >
                                    <span className="font-medium text-foreground">
                                      {evMeta ? evMeta.label : ev.status}
                                    </span>
                                    <div className="flex items-center gap-2 text-muted-foreground">
                                      {ev.temperatureC != null && (
                                        <span className="text-teal-700 font-medium">
                                          {ev.temperatureC} °C
                                        </span>
                                      )}
                                      {ev.humidityPercent != null && (
                                        <span className="text-sky-700 font-medium">
                                          {ev.humidityPercent}%
                                        </span>
                                      )}
                                      <span>{when(ev.timestamp)}</span>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
            )}

            {/* Farming Log + Timeline Grid */}
            <div
              className={`grid gap-5 ${
                isOperator || Boolean(logs.data?.length) ? "lg:grid-cols-2" : ""
              }`}
            >
              {/* Farming Log */}
              {(isOperator || Boolean(logs.data?.length)) && (
                <section
                  className="bento-card space-y-4 p-5 sm:p-6"
                  id="farming-log"
                >
                  <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-9 items-center justify-center rounded-xl bg-lime-50 text-lime-700">
                        <Sprout size={18} aria-hidden="true" />
                      </span>
                      <h3 className="text-lg font-semibold text-foreground">
                        Nhật ký canh tác
                      </h3>
                    </div>
                    {logs.data && (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                        {logs.data.length} bản ghi
                      </span>
                    )}
                  </div>

                  {logs.isPending ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      Đang tải nhật ký…
                    </p>
                  ) : logs.isError ? (
                    <p className="text-sm text-rose-700">
                      Chưa tải được nhật ký.
                    </p>
                  ) : !logs.data?.length ? (
                    <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-center text-sm text-muted-foreground">
                      Chưa ghi nhận nhật ký.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {logs.data.map((l, i) => {
                        const proof = l.proofImage || l.image;
                        return (
                          <div
                            key={l.id ?? i}
                            className="space-y-1.5 rounded-xl border border-border/80 bg-surface/50 p-3.5 text-sm"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                                {l.stage || "Chăm sóc"}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {formatDateText(l.date)}
                              </span>
                            </div>
                            <p className="text-sm text-foreground">
                              {l.action || l.notes || l.note}
                            </p>
                            {proof && (
                              <a
                                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                href={proof}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <span>Xem ảnh minh chứng</span>
                                <ExternalLink size={12} aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Timeline Stepper */}
              <section className="bento-card space-y-4 p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                      <Clock size={18} aria-hidden="true" />
                    </span>
                    <h3 className="text-lg font-semibold text-foreground">
                      Hành trình lô
                    </h3>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    {data.timeline.length} sự kiện
                  </span>
                </div>

                {!data.timeline.length ? (
                  <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-center text-sm text-muted-foreground">
                    Chưa có sự kiện hành trình nào được ghi nhận.
                  </div>
                ) : (
                  <ol className="relative ml-2.5 space-y-4 border-l-2 border-border pl-5">
                    {data.timeline.map((e, i) => {
                      const baseMeta = STAGE_META[e.stage] ?? {
                        label: e.stage,
                        dotClass: "bg-slate-500",
                        badgeClass:
                          "bg-slate-100 text-slate-700 border-slate-200",
                      };
                      const stageLabel =
                        e.stage === "WAREHOUSE_OUT" && !hasWarehouse
                          ? "Khởi hành"
                          : baseMeta.label;
                      const formattedDescription =
                        !isOperator &&
                        (e.stage === "WAREHOUSE_OUT" ||
                          e.stage === "DISPATCH" ||
                          e.stage === "TRANSFER")
                          ? e.stage === "TRANSFER"
                            ? "Đang luân chuyển giữa các kho lạnh AgriTrace."
                            : e.stage === "WAREHOUSE_OUT" && hasWarehouse
                              ? "Đã xuất kho lạnh và bàn giao đội xe vận chuyển."
                              : "Đã bàn giao đội xe lạnh tiếp nhận vận chuyển."
                          : e.stage === "SHIPPING" && e.description
                            ? SHIPMENT_STATUS_META[e.description]?.label ??
                              e.description
                            : e.description;
                      return (
                        <li key={i} className="relative">
                          <span
                            aria-hidden="true"
                            className={`absolute -left-[27px] top-1.5 size-3 rounded-full ring-4 ring-white ${baseMeta.dotClass}`}
                          />
                          <div className="space-y-1 rounded-xl bg-surface/50 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${baseMeta.badgeClass}`}
                              >
                                {stageLabel}
                              </span>
                              {e.timestamp && (
                                <span className="text-xs text-muted-foreground">
                                  {when(e.timestamp)}
                                </span>
                              )}
                            </div>
                            <p className="text-sm font-semibold text-foreground">
                              {e.title}
                            </p>
                            {formattedDescription && (
                              <p className="text-xs text-muted-foreground">
                                {formattedDescription}
                              </p>
                            )}
                            {(e.location || e.temperatureC != null) && (
                              <div className="flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
                                {e.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin size={11} aria-hidden="true" />
                                    {e.location}
                                  </span>
                                )}
                                {e.temperatureC != null && (
                                  <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                                    <Thermometer size={11} aria-hidden="true" />
                                    {e.temperatureC} °C
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </div>

            {/* Role-Aware Action Footer */}
            <div className="bento-card flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6">
              <p className="text-xs text-muted-foreground">
                Mã lô{" "}
                <span className="font-bold tracking-wide text-foreground">
                  {data.batchCode}
                </span>{" "}
                ·{" "}
                {isOperator
                  ? "Các mục chưa phát sinh trong vận hành được giữ trống để đối soát nội bộ."
                  : "Thông tin được đồng bộ từ nông trại, kho lạnh & đơn vị vận chuyển AgriTrace."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {!isOperator && (
                  <Link
                    href="/products"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    <ShoppingBag size={14} />
                    Khám phá nông sản sạch
                    <ArrowRight size={13} />
                  </Link>
                )}
                {isWarehouse && (
                  <Link
                    href="/dashboard/warehouse"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <Warehouse size={14} />
                    Mở quản lý kho
                    <ArrowRight size={13} />
                  </Link>
                )}
                {isFarmer && (
                  <Link
                    href="/dashboard/farmer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <Sprout size={14} />
                    Mở quản lý nông trại
                    <ArrowRight size={13} />
                  </Link>
                )}
                {isDistributor && (
                  <Link
                    href="/dashboard/distributor/receive"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <Truck size={14} />
                    Tiếp nhận vận chuyển
                    <ArrowRight size={13} />
                  </Link>
                )}
                {isAdmin && (
                  <Link
                    href="/dashboard/admin"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <LayoutDashboard size={14} />
                    Mở quản trị hệ thống
                    <ArrowRight size={13} />
                  </Link>
                )}
              </div>
            </div>

            {canPrintQrLabel && printing && (
              <QrLabelModal
                isOpen
                onClose={() => setPrinting(false)}
                defaultFarmAddress="Chưa ghi nhận"
                lot={{
                  code: data.batchCode,
                  product: data.productName ?? data.batchCode,
                  qty: "",
                  unit: "",
                  harvestDate: data.harvest.harvestDate ?? "",
                  expiryDate: data.harvest.expiryDate ?? undefined,
                  cert: data.farm.certification ?? undefined,
                  farmName: data.farm.name ?? undefined,
                  farmAddress: data.farm.location ?? undefined,
                  cultivation: data.farm.cultivation ?? undefined,
                }}
              />
            )}
          </article>
        )}
      </main>
    </div>
  );
}

export default function TraceabilityPage() {
  return (
    <Suspense
      fallback={
        <div className="biophilic-mesh min-h-screen px-4 py-12 text-center text-sm text-muted-foreground">
          Đang tải trang tra cứu nguồn gốc…
        </div>
      }
    >
      <TracePage />
    </Suspense>
  );
}
