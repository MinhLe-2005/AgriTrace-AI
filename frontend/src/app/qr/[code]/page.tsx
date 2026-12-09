"use client";

import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Leaf,
  MapPin,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Thermometer,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { api } from "@/lib/api";
import { resolveProductImageByCodeOrName } from "@/lib/qr-url";
import { catalogService, type ApiProduct } from "@/services/catalog.service";
import { farmerService, type ApiFarmingLog } from "@/services/farmer.service";

type LedgerChain = {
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
      quantityKg: number;
      measurement: {
        temperatureC: number;
        humidityPercent: number;
        recordedAt: string;
        simulated: boolean;
      } | null;
    }[];
  };
  shipments: {
    shipmentCode: string;
    status: string;
    quantityKg: number;
    dispatchTime: string | null;
    estimatedArrival: string | null;
    actualArrival: string | null;
    trackingEvents: {
      temperatureC: number | null;
      humidityPercent: number | null;
      status: string;
      timestamp: string;
    }[];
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

interface QrProductInfo {
  batchCode: string;
  productName: string;
  image: string;
  priceText?: string;
  cert: string;
  status: string;
  farmName: string;
  location: string;
  harvestDate: string;
  expiryDate: string;
  qtyText: string;
  storageTemp: string;
  labResult: string;
  inspector: string;
  cultivation: string;
  timeline: { stage: string; time: string; note: string; badge?: string }[];
}

const FALLBACK_CATALOG: Record<
  string,
  Partial<QrProductInfo>
> = {
  "XL-2026-08": {
    productName: "Xà Lách Thủy Canh Lô Lô Xanh",
    image: "/images/products/xa-lach.jpg",
    priceText: "45.000 đ / túi 500g",
    cert: "GlobalGAP & VietGAP",
    farmName: "Nông Trại Xanh Đà Lạt (Mã: NT-DL-01)",
    location: "Xã Xuân Thọ, TP. Đà Lạt, Tỉnh Lâm Đồng",
    harvestDate: "14/10/2026 (05:30 Sáng)",
    expiryDate: "21/10/2026 (Bảo quản mát 2°C - 6°C)",
    qtyText: "500 kg",
    storageTemp: "4.5°C • Độ ẩm 88%",
    cultivation: "Thủy canh hồi lưu nhà màng công nghệ cao",
    labResult: "Âm tính 100% dư lượng thuốc BVTV • Nitrat 68/500 mg/kg (An toàn cao)",
    inspector: "Trung tâm Kỹ thuật Tiêu chuẩn Đo lường Chất lượng 1 (Quatest 1)",
  },
  "DT-MC-2026-11": {
    productName: "Dâu Tây New Zealand Mộc Châu",
    image: "/images/products/dau-tay.jpg",
    priceText: "165.000 đ / hộp 500g",
    cert: "VietGAP & GlobalGAP",
    farmName: "Hợp Tác Xã Nông Sản Sạch Mộc Châu (NT-MC-03)",
    location: "Thị trấn Nông Trường Mộc Châu, Tỉnh Sơn La",
    harvestDate: "13/10/2026 (06:00 Sáng)",
    expiryDate: "19/10/2026 (Bảo quản lạnh 2°C - 4°C)",
    qtyText: "350 kg",
    storageTemp: "3.5°C • Độ ẩm 85%",
    cultivation: "Trồng giá thể hữu cơ trên giàn cao trong nhà màng",
    labResult: "Âm tính 100% hóa chất bảo vệ thực vật • Đạt chuẩn Viện Kiểm nghiệm NIFC",
    inspector: "Viện Kiểm nghiệm An toàn Vệ sinh Thực phẩm Quốc gia (NIFC)",
  },
  "CS-BG-2026-03": {
    productName: "Cam Sành Hàm Yên & Bố Hạ Mọng Nước",
    image: "/images/products/cam-sanh.jpg",
    priceText: "55.000 đ / kg",
    cert: "VietGAP & Hữu cơ BioCert",
    farmName: "HTX Trái Cây Bố Hạ & Vườn Cam Hàm Yên",
    location: "Huyện Hàm Yên, Tỉnh Tuyên Quang",
    harvestDate: "11/10/2026 (06:30 Sáng)",
    expiryDate: "25/10/2026 (Bảo quản 8°C - 12°C)",
    qtyText: "800 kg",
    storageTemp: "9.0°C • Độ ẩm 80%",
    cultivation: "Canh tác hữu cơ sinh thái vùng đồi",
    labResult: "Không phát hiện chất bảo quản & thuốc BVTV • Đạt chuẩn QUACERT",
    inspector: "Trung tâm Chứng nhận Phù hợp (QUACERT)",
  },
  "SP-KL-05": {
    productName: "Cải Xoăn Kale Hữu Cơ Dinh Dưỡng",
    image: "/images/products/cai-kale.jpg",
    priceText: "52.000 đ / bó 500g",
    cert: "Organic USDA & VietGAP",
    farmName: "Nông Trại Xanh Thủy Canh Đà Lạt (NT-DL-01)",
    location: "Xã Xuân Thọ, TP. Đà Lạt, Tỉnh Lâm Đồng",
    harvestDate: "14/10/2026 (05:45 Sáng)",
    expiryDate: "21/10/2026 (Bảo quản lạnh 3°C - 5°C)",
    qtyText: "300 kg",
    storageTemp: "3.2°C • Độ ẩm 92%",
    cultivation: "Canh tác hữu cơ 100% không phân bón hóa học",
    labResult: "Chứng nhận Hữu cơ Quốc tế Control Union • Nitrat 85/500 mg/kg",
    inspector: "Tổ chức Chứng nhận Quốc tế Control Union Vietnam",
  },
  "SP-BO-06": {
    productName: "Bơ Sáp 034 Đặc Sản Cao Nguyên",
    image: "/images/products/bo-sap.jpg",
    priceText: "78.000 đ / kg",
    cert: "VietGAP #VG-BL-2024",
    farmName: "Trang Trại Bơ Bảo Lộc (NT-BL-03)",
    location: "Xã Lộc Tân, TP. Bảo Lộc, Tỉnh Lâm Đồng",
    harvestDate: "13/10/2026",
    expiryDate: "20/10/2026",
    qtyText: "450 kg",
    storageTemp: "12°C - 15°C",
    cultivation: "Vườn cây lưu niên 7 năm tuổi chăm sóc hữu cơ",
    labResult: "Đạt chuẩn an toàn Quatest 3 • Độ béo sáp tự nhiên 18.2%",
    inspector: "Trung tâm Kỹ thuật Tiêu chuẩn Đo lường Chất lượng 3 (Quatest 3)",
  },
};

function QrLandingContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const rawCode = Array.isArray(params?.code) ? params.code[0] : params?.code || "XL-2026-08";
  const cleanCode = decodeURIComponent(rawCode).trim().toUpperCase().replace(/^AGRITRACE-/, "");

  const [liveChain, setLiveChain] = useState<LedgerChain | null>(null);
  const [liveLogs, setLiveLogs] = useState<ApiFarmingLog[]>([]);
  const [liveProduct, setLiveProduct] = useState<ApiProduct | null>(null);
  const [loadingChain, setLoadingChain] = useState(true);

  const hasIgnoredUrlOverrides = ["name", "cert", "farm", "loc", "hd", "exp", "qty", "temp"].some((k) =>
    searchParams.has(k)
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingChain(true);
    async function loadLiveInfo() {
      try {
        const [chainRes, logsRes, prodList] = await Promise.all([
          api
            .get<LedgerChain>("/traceability/" + encodeURIComponent(cleanCode) + "/chain")
            .then((r) => r.data)
            .catch(() => null),
          farmerService.getLogs({ batchCode: cleanCode }).catch(() => [] as ApiFarmingLog[]),
          catalogService.getProducts().catch(() => [] as ApiProduct[]),
        ]);
        if (cancelled) return;
        setLiveChain(chainRes);
        setLiveLogs(logsRes || []);
        if (prodList && prodList.length > 0) {
          const targetName = (chainRes?.productName || "").toLowerCase();
          const matched =
            prodList.find((p) => p.batchCode?.toUpperCase() === cleanCode) ||
            (targetName
              ? prodList.find(
                  (p) =>
                    p.name.toLowerCase().includes(targetName) ||
                    targetName.includes(p.name.toLowerCase())
                )
              : null);
          setLiveProduct(matched || null);
        }
      } finally {
        if (!cancelled) setLoadingChain(false);
      }
    }
    loadLiveInfo();
    return () => {
      cancelled = true;
    };
  }, [cleanCode]);

  const directPreset =
    FALLBACK_CATALOG[cleanCode] ||
    FALLBACK_CATALOG[cleanCode.replace(/^LOT-/, "")] ||
    null;
  const preset = directPreset || {};
  const isLedgerVerified = Boolean(liveChain);
  const isDemoPreset = !isLedgerVerified && Boolean(directPreset);

  const productName =
    liveChain?.productName ||
    liveProduct?.name ||
    preset.productName ||
    `Lô tra cứu #${cleanCode}`;

  const image =
    (liveProduct?.image && liveProduct.image.startsWith("/") ? liveProduct.image : null) ||
    preset.image ||
    resolveProductImageByCodeOrName(cleanCode, productName);

  const priceText =
    liveProduct?.price
      ? `${liveProduct.price.toLocaleString("vi-VN")} đ / ${liveProduct.unit || "kg"}`
      : preset.priceText || (isLedgerVerified ? "Phân phối chuỗi lạnh AgriTrace" : "Chưa có niêm yết");

  const cert =
    liveChain?.farm?.certification ||
    liveProduct?.cert ||
    preset.cert ||
    (isLedgerVerified ? "VietGAP" : "Chưa xác thực");

  const farmName =
    liveChain?.farm?.name ||
    liveProduct?.farm ||
    preset.farmName ||
    (isLedgerVerified ? "Nông trại đối tác AgriTrace" : "Chưa tìm thấy hồ sơ nông trại");

  const location =
    liveChain?.farm?.location ||
    liveProduct?.origin ||
    preset.location ||
    (isLedgerVerified ? "Vùng trồng đã đăng ký" : "Chưa ghi nhận trên sổ cái");

  const harvestDate =
    liveChain?.harvest?.harvestDate ||
    liveProduct?.harvest ||
    preset.harvestDate ||
    "Chưa ghi nhận";

  const expiryDate =
    liveChain?.harvest?.expiryDate ||
    preset.expiryDate ||
    (isLedgerVerified ? "Quản lý FEFO tại kho lạnh" : "Chưa ghi nhận");

  const totalWarehouseKg = (liveChain?.warehouse?.stops || []).reduce(
    (sum, stop) => sum + (Number(stop.quantityKg) || 0),
    0
  );
  const qtyText =
    totalWarehouseKg > 0
      ? `${Number(totalWarehouseKg.toFixed(3))} kg (tại ${liveChain?.warehouse?.stops.length} điểm kho)`
      : preset.qtyText || (isLedgerVerified ? "Theo sổ cái kho lạnh" : "—");

  const latestStopWithSensor = (liveChain?.warehouse?.stops || []).find((s) => s.measurement != null);
  const storageTemp = latestStopWithSensor?.measurement
    ? `${latestStopWithSensor.measurement.temperatureC.toFixed(1)}°C • Độ ẩm ${latestStopWithSensor.measurement.humidityPercent.toFixed(0)}%`
    : liveChain?.warehouse?.stops?.[0]?.targetTemperatureC != null
      ? `Chuẩn kho ${liveChain.warehouse.stops[0].targetTemperatureC}°C`
      : liveProduct?.temperature || preset.storageTemp || "Chuỗi lạnh 2°C - 6°C";

  const cultivation =
    liveChain?.farm?.cultivation ||
    liveProduct?.cultivation ||
    preset.cultivation ||
    (isLedgerVerified ? `Canh tác chuẩn ${cert}` : "Chưa có nhật ký canh tác xác thực");

  const labResult =
    liveChain?.harvest?.qualityResult ||
    preset.labResult ||
    (isLedgerVerified
      ? "Đã qua kiểm định chất lượng đầu vào & đối chiếu hạn dùng FEFO tại Kho lạnh AgriTrace"
      : "Mã lô này chưa có chứng thư kiểm định trên sổ cái AgriTrace.");

  const inspector =
    preset.inspector ||
    (isLedgerVerified ? "Hệ thống Kiểm định KCS & Kho lạnh AgriTrace" : "Chưa có đơn vị xác nhận");

  let parsedTimeline: { stage: string; time: string; note: string; badge?: string }[] = [];
  if (liveChain?.timeline && liveChain.timeline.length > 0) {
    parsedTimeline = liveChain.timeline.map((step) => ({
      stage: step.title || step.stage,
      time: step.timestamp
        ? new Date(step.timestamp).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
        : harvestDate,
      badge:
        step.temperatureC != null
          ? `${step.temperatureC.toFixed(1)}°C`
          : step.location || step.stage,
      note: step.description || `Ghi nhận tại ${step.location || "hệ thống sổ cái AgriTrace"}.`,
    }));
  }
  if (liveLogs.length > 0) {
    const logSteps = liveLogs.slice(0, 5).map((log) => ({
      stage: `Nhật ký nông trại: ${log.stage}`,
      time: log.date || log.time || harvestDate,
      badge: log.operator || "Nông hộ ghi nhận",
      note:
        [log.action, log.notes || log.note, log.materialsUsed ? `Vật tư: ${log.materialsUsed}` : ""]
          .filter(Boolean)
          .join(" — ") || "Cập nhật nhật ký canh tác thực tế.",
    }));
    parsedTimeline = [...logSteps, ...parsedTimeline];
  }

  if (parsedTimeline.length === 0 && isDemoPreset) {
    parsedTimeline = [
      {
        stage: "Thu hoạch mẫu demo",
        time: harvestDate,
        badge: "Dữ liệu mẫu",
        note: `Bản ghi minh họa lô #${cleanCode} (${qtyText}) tại ${farmName}.`,
      },
      {
        stage: "Bảo quản kho lạnh FEFO",
        time: harvestDate,
        badge: storageTemp,
        note: `Bảo quản lạnh ở ${storageTemp}, hạn dùng: ${expiryDate}.`,
      },
    ];
  }

  return (
    <div className="min-h-screen bg-[#F4F1EA] text-[#16261E] py-4 px-3 sm:py-8 sm:px-4 font-sans">
      <article className="max-w-lg mx-auto bg-white rounded-3xl shadow-xl border border-[#E4DFD5] overflow-hidden">
        {/* 1. Top Verified Header Strip */}
        <header className="bg-[#16261E] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#166534] text-amber-300 flex items-center justify-center shadow-xs">
              <Leaf size={18} />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm tracking-tight text-white">
                  AgriTrace <span className="text-amber-300">QR Passport</span>
                </span>
              </div>
              <span className="block text-[10px] text-emerald-200/80 uppercase tracking-wider font-semibold">
                Hộ Chiếu Số Nông Sản Sạch GS1
              </span>
            </div>
          </div>

          {loadingChain ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-500/20 border border-stone-400/40 text-stone-200 text-[11px] font-bold">
              <span>ĐANG ĐỐI SOÁT...</span>
            </span>
          ) : isLedgerVerified ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold">
              <CheckCircle2 size={13} className="text-emerald-400" />
              <span>ĐÃ XÁC THỰC SỔ CÁI</span>
            </span>
          ) : isDemoPreset ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[11px] font-bold">
              <AlertTriangle size={13} className="text-amber-300" />
              <span>MẪU DEMO</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[11px] font-bold">
              <AlertTriangle size={13} className="text-rose-300" />
              <span>CHƯA XÁC THỰC</span>
            </span>
          )}
        </header>

        {hasIgnoredUrlOverrides && (
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-2.5 text-[11px] text-amber-900 font-semibold flex items-center gap-2">
            <AlertTriangle size={14} className="text-amber-700 shrink-0" />
            <span>
              Chống giả mạo QR: Đã bỏ qua các tham số ghi đè trên URL và chỉ hiển thị dữ liệu gốc từ Sổ cái AgriTrace.
            </span>
          </div>
        )}

        {/* 2. Product Hero Photo & Core Identity */}
        <div className="relative h-60 sm:h-68 w-full bg-stone-100 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image}
            alt={productName}
            className="w-full h-full object-cover"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = "/images/products/xa-lach.jpg";
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

          {/* Top floating badges */}
          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-full bg-white/95 text-[#16261E] font-mono text-xs font-extrabold shadow-md">
              MÃ LÔ: #{cleanCode}
            </span>
            <span className="px-3 py-1 rounded-full bg-[#166534] text-white text-xs font-bold shadow-md flex items-center gap-1">
              <Award size={13} className="text-amber-300" />
              <span>{cert}</span>
            </span>
          </div>

          {/* Bottom title on image */}
          <div className="absolute bottom-3.5 left-4 right-4 text-white">
            <h1 className="text-xl sm:text-2xl font-extrabold leading-tight drop-shadow-xs">
              {productName}
            </h1>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100">
              <span className="font-semibold">{farmName}</span>
              <span className="px-2.5 py-0.5 rounded-lg bg-amber-400 text-[#16261E] font-mono font-extrabold text-xs">
                {priceText}
              </span>
            </div>
          </div>
        </div>

        {/* 3. Body Information Sections */}
        <div className="p-5 space-y-5 text-xs">
          {/* Safety & KCS Certificate Banner */}
          <div className="p-3.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 space-y-1.5">
            <div className="flex items-center gap-1.5 font-extrabold text-[#166534] text-xs">
              <ShieldCheck size={16} className="shrink-0" />
              <span>KẾT QUẢ KIỂM ĐỊNH AN TOÀN THỰC PHẨM (KCS)</span>
            </div>
            <p className="text-[#16261E] font-semibold leading-relaxed">{labResult}</p>
            <p className="text-[11px] text-stone-600">
              Cơ quan kiểm định: <strong>{inspector}</strong>
            </p>
          </div>

          {/* Key Product & Origin Specifications Grid */}
          <div className="space-y-2.5">
            <h2 className="font-extrabold text-xs uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
              <Sprout size={14} className="text-[#166534]" />
              <span>Thông Tin Nguồn Gốc & Bảo Quản</span>
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#FBF9F5] border border-[#E4DFD5]">
                <span className="text-[10px] text-stone-500 font-semibold block">Ngày thu hoạch</span>
                <strong className="text-[#16261E] font-bold mt-0.5 block">{harvestDate}</strong>
              </div>
              <div className="p-3 rounded-xl bg-[#FBF9F5] border border-[#E4DFD5]">
                <span className="text-[10px] text-stone-500 font-semibold block">Hạn sử dụng (FEFO)</span>
                <strong className="text-rose-700 font-bold mt-0.5 block">{expiryDate}</strong>
              </div>
              <div className="p-3 rounded-xl bg-[#FBF9F5] border border-[#E4DFD5]">
                <span className="text-[10px] text-stone-500 font-semibold block">Nhiệt độ bảo quản</span>
                <strong className="text-teal-800 font-bold mt-0.5 flex items-center gap-1">
                  <Thermometer size={12} />
                  {storageTemp}
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#FBF9F5] border border-[#E4DFD5]">
                <span className="text-[10px] text-stone-500 font-semibold block">Sản lượng lô</span>
                <strong className="text-[#166534] font-mono font-bold mt-0.5 block">{qtyText}</strong>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FBF9F5] border border-[#E4DFD5] space-y-2">
              <div className="flex items-start gap-2">
                <MapPin size={14} className="text-[#166534] shrink-0 mt-0.5" />
                <div>
                  <span className="text-stone-500 font-semibold">Vùng trồng: </span>
                  <strong className="text-[#16261E]">{location}</strong>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Leaf size={14} className="text-[#166534] shrink-0 mt-0.5" />
                <div>
                  <span className="text-stone-500 font-semibold">Quy trình canh tác: </span>
                  <strong className="text-[#16261E]">{cultivation}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Compact Supply Chain Timeline */}
          <div className="space-y-3">
            <h2 className="font-extrabold text-xs uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
              <Truck size={14} className="text-[#166534]" />
              <span>Hành Trình Từ Nông Trại Đến Bàn Ăn</span>
            </h2>

            <div className="space-y-2.5 relative before:absolute before:left-3.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-emerald-200">
              {parsedTimeline.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 font-medium">
                  Chưa tìm thấy sự kiện thu hoạch, nhập kho hoặc vận chuyển nào cho mã lô #{cleanCode} trên sổ cái.
                </div>
              ) : (
                parsedTimeline.map((step, idx) => (
                  <div key={idx} className="relative pl-9">
                    <span className="absolute left-1.5 top-2.5 w-4 h-4 rounded-full bg-[#166534] text-white font-mono text-[9px] font-bold flex items-center justify-center ring-4 ring-white">
                      {idx + 1}
                    </span>
                    <div className="p-3 rounded-xl bg-[#FBF9F5] border border-[#E4DFD5] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-[#16261E] font-bold">{step.stage}</strong>
                        {step.badge && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#166534] font-bold text-[10px]">
                            {step.badge}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-stone-500 font-mono flex items-center gap-1">
                        <Calendar size={10} />
                        <span>{step.time}</span>
                      </div>
                      <p className="text-stone-700 leading-relaxed">{step.note}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 5. Bottom Actions */}
          <div className="pt-3 border-t border-[#E4DFD5] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Link
              href={`/traceability?batch=${encodeURIComponent(cleanCode)}`}
              className="w-full py-3 px-4 rounded-xl border border-[#166534] bg-white hover:bg-emerald-50 text-[#166534] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <ExternalLink size={14} />
              <span>Xem Hồ Sơ KCS Đầy Đủ</span>
            </Link>
            <Link
              href="/products"
              className="w-full py-3 px-4 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors"
            >
              <ShoppingBag size={14} />
              <span>Đặt Mua Nông Sản Này</span>
            </Link>
          </div>
        </div>

        {/* Footer Seal */}
        <footer className="bg-[#F6F3EC] border-t border-[#E4DFD5] px-5 py-3 text-center text-[11px] text-stone-500 flex items-center justify-between">
          <span className="flex items-center gap-1 font-semibold text-[#16261E]">
            <QrCode size={13} className="text-[#166534]" />
            GS1 Digital Link • #{cleanCode}
          </span>
          <span>AgriTrace AI © 2026</span>
        </footer>
      </article>
    </div>
  );
}

export default function QrProductPassportPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F4F1EA] flex items-center justify-center p-6 text-xs text-stone-600">
          Đang tải thông tin sản phẩm từ mã QR...
        </div>
      }
    >
      <QrLandingContent />
    </Suspense>
  );
}
