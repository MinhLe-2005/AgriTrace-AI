"use client";

import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Clock,
  Edit3,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Sprout,
  Sun,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiErrorMessage } from "@/lib/api";
import {
  farmerService,
  type ApiCropSeason,
  type ApiCropSeasonPlanResponse,
  type ApiPlannedCropItem,
} from "@/services/farmer.service";
import { toast } from "@/stores/toast-store";

type FarmOption = {
  code: string;
  name: string;
};

type CropSeasonsPanelProps = {
  ownerId: string;
  farms: FarmOption[];
  productNames: string[];
  farmChangeAlert?: { farmCode?: string; reason: string } | null;
  onClearFarmChangeAlert?: () => void;
};

function computePhasesForSpan(startMonth: number, endMonth: number): ("PREPARE" | "PEAK" | "LATE" | "REST")[] {
  const duration = ((endMonth - startMonth + 12) % 12) + 1;
  const prepareMonth = ((startMonth - 2 + 12) % 12) + 1;
  return Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const dist = (m - startMonth + 12) % 12;
    if (dist < duration) {
      const isFinal = duration >= 2 && dist === duration - 1;
      return isFinal ? "LATE" : "PEAK";
    }
    if (m === prepareMonth && duration < 11) {
      return "PREPARE";
    }
    return "REST";
  });
}

export type LocalSeasonCode = "UPCOMING" | "IN_SEASON" | "LATE_SEASON" | "OFF_SEASON";

export function evaluateSeasonStatusClient(
  startMonth: number,
  endMonth: number,
  currentMonth: number
): {
  code: LocalSeasonCode;
  label: string;
  crossYear: boolean;
  durationMonths: number;
  inWindow: boolean;
} {
  const crossYear = startMonth > endMonth;
  const durationMonths = ((endMonth - startMonth + 12) % 12) + 1;
  const distanceFromStart = (currentMonth - startMonth + 12) % 12;

  if (durationMonths === 12) {
    return { code: "IN_SEASON", label: "Đang vào mùa", crossYear, durationMonths, inWindow: true };
  }
  if (distanceFromStart < durationMonths) {
    const isFinal = durationMonths >= 2 && distanceFromStart === durationMonths - 1;
    return {
      code: isFinal ? "LATE_SEASON" : "IN_SEASON",
      label: isFinal ? "Cuối mùa" : "Đang vào mùa",
      crossYear,
      durationMonths,
      inWindow: true,
    };
  }
  const upcomingMonth = ((startMonth - 2 + 12) % 12) + 1;
  if (currentMonth === upcomingMonth) {
    return { code: "UPCOMING", label: "Sắp vào mùa", crossYear, durationMonths, inWindow: false };
  }
  return { code: "OFF_SEASON", label: "Hết mùa", crossYear, durationMonths, inWindow: false };
}

function isMonthActiveInSpan(startMonth: number, endMonth: number, month: number): boolean {
  const duration = ((endMonth - startMonth + 12) % 12) + 1;
  const dist = (month - startMonth + 12) % 12;
  return dist < duration;
}

const SEASON_STYLE_MAP: Record<LocalSeasonCode, { pill: string; border: string }> = {
  IN_SEASON: {
    pill: "bg-emerald-100 text-emerald-800 border-emerald-200",
    border: "border-emerald-200",
  },
  UPCOMING: {
    pill: "bg-sky-100 text-sky-800 border-sky-200",
    border: "border-sky-200",
  },
  LATE_SEASON: {
    pill: "bg-amber-100 text-amber-900 border-amber-300",
    border: "border-amber-200",
  },
  OFF_SEASON: {
    pill: "bg-slate-100 text-slate-700 border-slate-300",
    border: "border-gray-200",
  },
};

export function CropSeasonsPanel({
  ownerId,
  farms,
  productNames,
  farmChangeAlert,
  onClearFarmChangeAlert,
}: CropSeasonsPanelProps) {
  const realCurrentMonth = new Date().getMonth() + 1;
  const [selectedMonth, setSelectedMonth] = useState<number>(realCurrentMonth);
  const [farmFilter, setFarmFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | LocalSeasonCode>("ALL");
  const [seasons, setSeasons] = useState<ApiCropSeason[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // AI Crop Season Planner state
  const [isAiPlannerOpen, setIsAiPlannerOpen] = useState(false);
  const [aiPlanLoading, setAiPlanLoading] = useState(false);
  const [aiApplying, setAiApplying] = useState(false);
  const [aiPlanData, setAiPlanData] = useState<ApiCropSeasonPlanResponse | null>(null);
  const [aiDraftItems, setAiDraftItems] = useState<ApiPlannedCropItem[]>([]);
  const [aiBannerCheck, setAiBannerCheck] = useState<{
    farmCode: string;
    needsReplan: boolean;
    replanReasons: string[];
  } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSeason, setEditingSeason] = useState<ApiCropSeason | null>(null);
  const [formFarmCode, setFormFarmCode] = useState<string>(farms[0]?.code || "NT-DL-01");
  const [formProductName, setFormProductName] = useState<string>(productNames[0] || "");
  const [formCategory, setFormCategory] = useState<string>("trai_cay");
  const [formStartMonth, setFormStartMonth] = useState<number>(11);
  const [formEndMonth, setFormEndMonth] = useState<number>(2);
  const [formPeakMultiplier, setFormPeakMultiplier] = useState<string>("1.30");
  const [formNotes, setFormNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);

  const loadSeasons = useCallback(async () => {
    setLoading(true);
    try {
      const data = await farmerService.getCropSeasons({
        ownerId,
        farmCode: farmFilter,
        month: selectedMonth,
      });
      setSeasons(data);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [ownerId, farmFilter, selectedMonth]);

  useEffect(() => {
    void loadSeasons();
  }, [loadSeasons]);

  const primaryFarmCode = farms[0]?.code || "";
  const effectiveCheckFarmCode = farmFilter !== "ALL" ? farmFilter : primaryFarmCode;

  const checkSmartReplanBanner = useCallback(async () => {
    if (!effectiveCheckFarmCode) return;
    try {
      const plan = await farmerService.generateAiSeasonPlan({ ownerId, farmCode: effectiveCheckFarmCode });
      setAiBannerCheck({
        farmCode: plan.farmCode,
        needsReplan: plan.needsReplan,
        replanReasons: plan.replanReasons || [],
      });
    } catch {
      // Non-fatal check
    }
  }, [ownerId, effectiveCheckFarmCode]);

  useEffect(() => {
    void checkSmartReplanBanner();
  }, [checkSmartReplanBanner]);

  const openAiPlannerModal = async (preferredFarmCode?: string) => {
    const targetFarm = preferredFarmCode || (farmFilter !== "ALL" ? farmFilter : farms[0]?.code || "NT-DL-01");
    setIsAiPlannerOpen(true);
    setAiPlanLoading(true);
    try {
      const plan = await farmerService.generateAiSeasonPlan({ ownerId, farmCode: targetFarm });
      setAiPlanData(plan);
      setAiDraftItems(plan.items || []);
      setAiBannerCheck({
        farmCode: plan.farmCode,
        needsReplan: plan.needsReplan,
        replanReasons: plan.replanReasons || [],
      });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể chạy AI lập lịch trình mùa vụ"));
      setIsAiPlannerOpen(false);
    } finally {
      setAiPlanLoading(false);
    }
  };

  const updateAiDraftHa = (index: number, nextHaRaw: number) => {
    const nextHa = Number.isFinite(nextHaRaw) && nextHaRaw > 0 ? Math.round(nextHaRaw * 100) / 100 : 0.1;
    setAiDraftItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const oldHa = item.allocatedHectares > 0 ? item.allocatedHectares : 1;
        const yieldPerHa = item.estimatedYieldKg > 0 ? item.estimatedYieldKg / oldHa : 12000;
        return {
          ...item,
          allocatedHectares: nextHa,
          estimatedYieldKg: Math.round(nextHa * yieldPerHa),
        };
      })
    );
  };

  const updateAiDraftMonths = (index: number, nextStart: number, nextEnd: number) => {
    const durationMonths = ((nextEnd - nextStart + 12) % 12) + 1;
    const crossYear = nextStart > nextEnd;
    const monthlyPhases = computePhasesForSpan(nextStart, nextEnd);
    setAiDraftItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              startMonth: nextStart,
              endMonth: nextEnd,
              durationMonths,
              crossYear,
              monthlyPhases,
            }
          : item
      )
    );
  };

  const aiLiveLandStats = useMemo(() => {
    const totalHa = aiDraftItems.reduce((sum, item) => sum + (item.allocatedHectares || 0), 0);
    const perennialHa = aiDraftItems
      .filter((i) => i.cropGroup === "PERENNIAL")
      .reduce((sum, item) => sum + (item.allocatedHectares || 0), 0);
    const shortCycleHa = aiDraftItems
      .filter((i) => i.cropGroup !== "PERENNIAL")
      .reduce((sum, item) => sum + (item.allocatedHectares || 0), 0);
    const totalYieldKg = aiDraftItems.reduce((sum, item) => sum + (item.estimatedYieldKg || 0), 0);
    const maxBudget = aiPlanData?.totalAreaHectares || 0;
    const roundedTotal = Math.round(totalHa * 100) / 100;
    return {
      totalHa: roundedTotal,
      perennialHa: Math.round(perennialHa * 100) / 100,
      shortCycleHa: Math.round(shortCycleHa * 100) / 100,
      totalYieldKg: Math.round(totalYieldKg),
      overBudget: maxBudget > 0 && roundedTotal - maxBudget > 0.05,
    };
  }, [aiDraftItems, aiPlanData]);

  const handleApplyAiPlan = async () => {
    if (!aiPlanData || aiDraftItems.length === 0) return;
    setAiApplying(true);
    try {
      await farmerService.applyAiSeasonPlan({
        ownerId,
        farmCode: aiPlanData.farmCode,
        items: aiDraftItems.map((item) => ({
          productName: item.productName,
          categoryCode: item.categoryCode,
          startMonth: item.startMonth,
          endMonth: item.endMonth,
          allocatedHectares: item.allocatedHectares,
          estimatedYieldKg: item.estimatedYieldKg,
          peakMultiplier: item.demandMultiplier,
          notes: `${item.allocatedHectares} ha • Dự kiến ~${item.estimatedYieldKg.toLocaleString("vi-VN")} kg • ${item.reason}`,
        })),
      });
      toast.success(`Đã áp dụng lịch trình mùa vụ AI cho ${aiPlanData.farmName}!`);
      setIsAiPlannerOpen(false);
      onClearFarmChangeAlert?.();
      await loadSeasons();
      await checkSmartReplanBanner();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể áp dụng lịch mùa vụ AI"));
    } finally {
      setAiApplying(false);
    }
  };

  const counts = useMemo(() => {
    const map: Record<LocalSeasonCode, number> = {
      IN_SEASON: 0,
      UPCOMING: 0,
      LATE_SEASON: 0,
      OFF_SEASON: 0,
    };
    for (const s of seasons) {
      const code = (s.seasonCode ||
        evaluateSeasonStatusClient(s.startMonth, s.endMonth, selectedMonth).code) as LocalSeasonCode;
      if (code in map) map[code]++;
    }
    return map;
  }, [seasons, selectedMonth]);

  const visibleSeasons = useMemo(() => {
    return seasons.filter((s) => {
      if (statusFilter === "ALL") return true;
      const code =
        s.seasonCode || evaluateSeasonStatusClient(s.startMonth, s.endMonth, selectedMonth).code;
      return code === statusFilter;
    });
  }, [seasons, statusFilter, selectedMonth]);

  const liveModalPreview = useMemo(() => {
    return evaluateSeasonStatusClient(formStartMonth, formEndMonth, selectedMonth);
  }, [formStartMonth, formEndMonth, selectedMonth]);

  const openCreateModal = () => {
    setEditingSeason(null);
    setFormFarmCode(farmFilter !== "ALL" ? farmFilter : farms[0]?.code || "NT-DL-01");
    setFormProductName(productNames[0] || "Dâu Tây / Nông sản sạch");
    setFormCategory("trai_cay");
    setFormStartMonth(11);
    setFormEndMonth(2);
    setFormPeakMultiplier("1.32");
    setFormNotes("");
    setIsModalOpen(true);
  };

  const openEditModal = (season: ApiCropSeason) => {
    setEditingSeason(season);
    setFormFarmCode(season.farmCode || farms[0]?.code || "NT-DL-01");
    setFormProductName(season.productName);
    setFormCategory(season.categoryCode || "trai_cay");
    setFormStartMonth(season.startMonth);
    setFormEndMonth(season.endMonth);
    setFormPeakMultiplier(String(season.peakMultiplier || 1.3));
    setFormNotes(season.notes || "");
    setIsModalOpen(true);
  };

  const handleSaveSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProductName.trim()) {
      toast.error("Vui lòng nhập hoặc chọn tên nông sản!");
      return;
    }
    const peakNum = Number(formPeakMultiplier);
    const safePeak = Number.isFinite(peakNum) && peakNum > 0 ? peakNum : 1.3;

    setSubmitting(true);
    try {
      const payload = {
        ownerId,
        farmCode: formFarmCode,
        productName: formProductName.trim(),
        categoryCode: formCategory,
        startMonth: formStartMonth,
        endMonth: formEndMonth,
        peakMultiplier: safePeak,
        notes: formNotes.trim() || undefined,
      };
      if (editingSeason) {
        await farmerService.updateCropSeason(editingSeason.id, payload);
        toast.success(`Đã cập nhật mùa vụ "${payload.productName}" (T${formStartMonth} → T${formEndMonth})!`);
      } else {
        await farmerService.createCropSeason(payload);
        toast.success(`Đã thêm mùa vụ "${payload.productName}" (T${formStartMonth} → T${formEndMonth})!`);
      }
      setIsModalOpen(false);
      await loadSeasons();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSeason = async (season: ApiCropSeason) => {
    if (!confirm(`Xác nhận xóa cấu hình mùa vụ "${season.productName}" (T${season.startMonth} → T${season.endMonth})?`)) {
      return;
    }
    try {
      await farmerService.deleteCropSeason(season.id);
      setSeasons((prev) => prev.filter((item) => item.id !== season.id));
      toast.info(`Đã xóa mùa vụ "${season.productName}"`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Month Simulator Controls */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
              <CalendarRange size={12} /> Thuật Toán Mùa Vụ Canh Tác
            </span>
            <span className="text-[11px] font-semibold text-gray-500">
              • Hỗ trợ vắt qua năm mới (VD: Tháng 11 → Tháng 2) • Đồng bộ AI Dự Báo Nhu Cầu
            </span>
          </div>
          <h3 className="font-bold text-base text-gray-900">
            Quản Lý & Tính Toán Trạng Thái Mùa Vụ (Tháng {selectedMonth}
            {selectedMonth === realCurrentMonth ? " - Hiện tại" : " - Mô phỏng"})
          </h3>
          <p className="text-xs text-gray-500">
            Hệ thống tự động phân loại 4 nhãn <strong>Sắp vào mùa</strong>, <strong>Đang vào mùa</strong>,{" "}
            <strong>Cuối mùa</strong>, <strong>Hết mùa</strong> và truyền hệ số sang công cụ dự báo sức mua.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-emerald-50/70 border border-emerald-200 rounded-xl px-2.5 py-1.5 text-xs">
            <Clock size={13} className="text-emerald-700" />
            <span className="font-semibold text-emerald-900">Xem theo tháng:</span>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              aria-label="Chọn tháng xem mùa vụ"
              className="bg-white border border-emerald-200 rounded-lg px-2 py-1 font-bold text-emerald-900 cursor-pointer"
            >
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                <option key={m} value={m}>
                  Tháng {m} {m === realCurrentMonth ? "(Hiện tại)" : ""}
                </option>
              ))}
            </select>
          </div>

          <select
            value={farmFilter}
            onChange={(e) => setFarmFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-semibold text-gray-800"
          >
            <option value="ALL">Tất cả nông trại ({farms.length})</option>
            {farms.map((farm) => (
              <option key={farm.code} value={farm.code}>
                {farm.name} ({farm.code})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void openAiPlannerModal()}
            className="px-4 py-2 bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 text-white font-bold text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Wand2 size={14} /> AI Lập Lịch Trình Mùa Vụ
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus size={14} /> Thêm Mùa Vụ Mới
          </button>
        </div>
      </div>

      {/* Smart Farm Change Auto-Sync Banner (Bước 3) */}
      {(farmChangeAlert || (aiBannerCheck?.needsReplan && aiBannerCheck.replanReasons.length > 0)) && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <Sparkles size={17} className="text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Nông trại vừa có thay đổi (
                {farmChangeAlert
                  ? farmChangeAlert.reason
                  : aiBannerCheck?.replanReasons.slice(0, 2).join(" • ")}
                ) — Bấm để AI tính lại lịch mùa vụ phù hợp
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                AI sẽ tự đọc quỹ đất mới, khí hậu vùng miền, sức mua 30 ngày gần nhất và cân đối lại ma trận 12 tháng.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void openAiPlannerModal(farmChangeAlert?.farmCode || aiBannerCheck?.farmCode)}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
          >
            <Wand2 size={14} /> AI Tính Lại Lịch Mùa Vụ
          </button>
        </div>
      )}

      {/* 4 Season Status KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === "IN_SEASON" ? "ALL" : "IN_SEASON"))}
          className={`text-left p-4 rounded-2xl border bg-white shadow-xs transition-all cursor-pointer ${
            statusFilter === "IN_SEASON" ? "border-emerald-600 ring-2 ring-emerald-500/20" : "border-gray-200 hover:border-emerald-300"
          }`}
        >
          <div className="text-[11px] font-bold text-emerald-700 uppercase flex items-center gap-1.5">
            <CheckCircle2 size={14} /> Đang vào mùa
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{counts.IN_SEASON}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Sản lượng & sức mua cao nhất</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === "UPCOMING" ? "ALL" : "UPCOMING"))}
          className={`text-left p-4 rounded-2xl border bg-white shadow-xs transition-all cursor-pointer ${
            statusFilter === "UPCOMING" ? "border-sky-600 ring-2 ring-sky-500/20" : "border-gray-200 hover:border-sky-300"
          }`}
        >
          <div className="text-[11px] font-bold text-sky-700 uppercase flex items-center gap-1.5">
            <Sparkles size={14} /> Sắp vào mùa
          </div>
          <div className="text-2xl font-extrabold text-sky-700 mt-1">{counts.UPCOMING}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Chuẩn bị phân bón & xuống giống</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === "LATE_SEASON" ? "ALL" : "LATE_SEASON"))}
          className={`text-left p-4 rounded-2xl border bg-white shadow-xs transition-all cursor-pointer ${
            statusFilter === "LATE_SEASON" ? "border-amber-600 ring-2 ring-amber-500/20" : "border-gray-200 hover:border-amber-300"
          }`}
        >
          <div className="text-[11px] font-bold text-amber-800 uppercase flex items-center gap-1.5">
            <Sun size={14} /> Cuối mùa
          </div>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{counts.LATE_SEASON}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Tháng cuối vụ, ưu tiên thu dứt điểm</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === "OFF_SEASON" ? "ALL" : "OFF_SEASON"))}
          className={`text-left p-4 rounded-2xl border bg-white shadow-xs transition-all cursor-pointer ${
            statusFilter === "OFF_SEASON" ? "border-slate-600 ring-2 ring-slate-500/20" : "border-gray-200 hover:border-slate-300"
          }`}
        >
          <div className="text-[11px] font-bold text-slate-600 uppercase flex items-center gap-1.5">
            <Sprout size={14} /> Hết mùa
          </div>
          <div className="text-2xl font-extrabold text-slate-700 mt-1">{counts.OFF_SEASON}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Nghỉ đất / dưỡng cây chờ vụ mới</div>
        </button>
      </div>

      {/* Season Cards Grid */}
      {loading ? (
        <div className="bg-white p-8 rounded-2xl border border-gray-200 text-center text-xs text-gray-500">
          <RefreshCw size={22} className="animate-spin mx-auto text-emerald-600 mb-2" />
          Đang tính toán trạng thái mùa vụ từ máy chủ...
        </div>
      ) : visibleSeasons.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-dashed border-gray-300 text-center text-xs text-gray-500 space-y-2">
          <CalendarRange size={30} className="mx-auto text-emerald-600/50" />
          <p className="font-semibold">Chưa có cấu hình mùa vụ nào trong bộ lọc này.</p>
          {statusFilter !== "ALL" && (
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className="px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold cursor-pointer"
            >
              Xem tất cả mùa vụ
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleSeasons.map((season) => {
            const evalRes = evaluateSeasonStatusClient(
              season.startMonth,
              season.endMonth,
              selectedMonth
            );
            const code = (season.seasonCode || evalRes.code) as LocalSeasonCode;
            const label = season.seasonLabel || evalRes.label;
            const isCrossYear = season.crossYear ?? evalRes.crossYear;
            const duration = season.durationMonths ?? evalRes.durationMonths;
            const style = SEASON_STYLE_MAP[code] || SEASON_STYLE_MAP.OFF_SEASON;

            return (
              <div
                key={season.id}
                className={`bg-white rounded-2xl border ${style.border} p-5 shadow-xs space-y-3.5 flex flex-col justify-between`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {season.farmCode && (
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {season.farmCode}
                        </span>
                      )}
                      {isCrossYear && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-800 border border-purple-200">
                          Vắt qua năm mới
                        </span>
                      )}
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${style.pill}`}>
                      {label}
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm font-extrabold text-gray-900">{season.productName}</h4>
                    <div className="text-xs text-gray-600 mt-1 flex flex-wrap items-center gap-3">
                      <span>
                        Khung vụ: <strong className="text-emerald-800">Tháng {season.startMonth} → Tháng {season.endMonth}</strong> ({duration} tháng)
                      </span>
                      <span className="text-[11px] font-semibold text-gray-500">
                        Hệ số AI: <strong className="text-gray-800">×{season.effectiveDemandMultiplier ?? season.peakMultiplier ?? 1.3}</strong>
                      </span>
                      {typeof season.allocatedHectares === "number" && season.allocatedHectares > 0 && (
                        <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                          {season.allocatedHectares} ha
                          {typeof season.estimatedYieldKg === "number" && season.estimatedYieldKg > 0
                            ? ` • ~${season.estimatedYieldKg.toLocaleString("vi-VN")} kg`
                            : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 12-Month Calendar Bar */}
                  <div className="space-y-1">
                    <div className="grid grid-cols-12 gap-1">
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                        const inSpan = isMonthActiveInSpan(season.startMonth, season.endMonth, m);
                        const isSelectedMonth = m === selectedMonth;
                        return (
                          <div
                            key={m}
                            className={`text-center py-1 rounded text-[10px] font-bold transition-all ${
                              inSpan
                                ? isSelectedMonth
                                  ? "bg-emerald-700 text-white ring-2 ring-emerald-400"
                                  : "bg-emerald-100 text-emerald-800"
                                : isSelectedMonth
                                ? "bg-amber-100 text-amber-900 ring-2 ring-amber-400"
                                : "bg-gray-100 text-gray-400"
                            }`}
                            title={`Tháng ${m}`}
                          >
                            T{m}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {season.notes && (
                    <p className="text-[11px] text-gray-600 bg-gray-50 rounded-xl px-3 py-2 border border-gray-100">
                      {season.notes}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => openEditModal(season)}
                    className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 size={13} /> Chỉnh sửa mùa vụ
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSeason(season)}
                    className="p-2 text-gray-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                    title="Xóa cấu hình mùa vụ"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal AI Lập Lịch Trình Mùa Vụ Cho Từng Nông Trại */}
      {isAiPlannerOpen && (
        <div
          onClick={() => setIsAiPlannerOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-6xl max-h-[92vh] rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col cursor-default"
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-emerald-950 to-teal-900 text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <Wand2 size={20} className="text-emerald-300" />
                <div>
                  <h3 className="text-sm font-extrabold">
                    AI Lập & Tối Ưu Lịch Trình Mùa Vụ Cho Từng Nông Trại
                  </h3>
                  <p className="text-[11px] text-emerald-200/90">
                    Tự động tổng hợp quỹ đất, khí hậu vùng miền, danh sách nông sản & sức mua 30 ngày để phân bổ vụ trồng
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={aiPlanData?.farmCode || farms[0]?.code || ""}
                  onChange={(e) => void openAiPlannerModal(e.target.value)}
                  disabled={aiPlanLoading}
                  className="px-3 py-1.5 rounded-xl bg-white/15 border border-white/25 text-white text-xs font-bold cursor-pointer"
                >
                  {farms.map((f) => (
                    <option key={f.code} value={f.code} className="text-gray-900">
                      {f.name} ({f.code})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setIsAiPlannerOpen(false)}
                  className="text-emerald-200 hover:text-white cursor-pointer p-1"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {aiPlanLoading || !aiPlanData ? (
              <div className="p-12 text-center space-y-3 text-xs text-gray-600">
                <RefreshCw size={28} className="animate-spin mx-auto text-emerald-700" />
                <p className="font-bold text-sm text-gray-900">
                  AI đang đọc dữ liệu nông trại, khí hậu vùng miền & tốc độ tiêu thụ...
                </p>
                <p>Đang tính toán phân bổ hecta, sản lượng dự kiến và ma trận lịch 12 tháng.</p>
              </div>
            ) : (
              <>
                <div className="p-6 space-y-5 overflow-y-auto text-xs">
                  {/* 1. Tóm tắt quỹ đất & khí hậu */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className="lg:col-span-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-emerald-950">
                          {aiPlanData.farmName} ({aiPlanData.totalAreaHectares} ha)
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            aiLiveLandStats.overBudget
                              ? "bg-rose-100 text-rose-800 border-rose-300"
                              : "bg-white text-emerald-800 border-emerald-300"
                          }`}
                        >
                          Đã phân bổ {aiLiveLandStats.totalHa} / {aiPlanData.totalAreaHectares} ha cho {aiDraftItems.length} nông sản
                        </span>
                      </div>
                      <p className="text-emerald-900">
                        Phân bổ: <strong>{aiLiveLandStats.perennialHa} ha cây ăn quả lâu năm</strong> ·{" "}
                        <strong>{aiLiveLandStats.shortCycleHa} ha luân canh ngắn ngày</strong> · Tổng sản lượng dự kiến:{" "}
                        <strong>~{aiLiveLandStats.totalYieldKg.toLocaleString("vi-VN")} kg</strong>
                        {aiLiveLandStats.totalYieldKg >= 1000
                          ? ` (~${(aiLiveLandStats.totalYieldKg / 1000).toFixed(1)} tấn)`
                          : ""}
                      </p>
                      {aiLiveLandStats.overBudget && (
                        <p className="text-[11px] font-bold text-rose-700">
                          Cảnh báo: Tổng diện tích bạn vừa chỉnh ({aiLiveLandStats.totalHa} ha) đang vượt quá quỹ đất của nông trại ({aiPlanData.totalAreaHectares} ha).
                        </p>
                      )}
                    </div>

                    <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 space-y-1">
                      <div className="font-bold text-sky-900 flex items-center gap-1.5">
                        <MapPin size={14} className="text-sky-700" /> {aiPlanData.climateZone}
                      </div>
                      <p className="text-[11px] text-sky-900/90 leading-relaxed">{aiPlanData.climateSummary}</p>
                      <p className="text-[10px] text-sky-700 font-semibold pt-0.5">
                        Dữ liệu đối chiếu: {aiPlanData.analyzedOrdersCount} đơn hàng • {aiPlanData.existingSeasonsCount} mùa vụ cũ
                      </p>
                    </div>
                  </div>

                  {/* 2. Bảng chi tiết từng nông sản được AI xếp lịch (cho phép chỉnh tay ha & tháng) */}
                  <div className="rounded-2xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 bg-stone-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-bold text-gray-900 text-xs">
                        Bảng Chi Tiết Nông Sản Được AI Xếp Lịch (Có thể tăng/giảm ha hoặc dời tháng)
                      </h4>
                      <span className="text-[11px] text-gray-500">Chỉnh sửa trực tiếp trước khi bấm Áp dụng</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-stone-50/70 text-[10px] font-bold uppercase text-stone-500 border-b border-gray-200">
                            <th className="py-2.5 px-3">Nông Sản</th>
                            <th className="py-2.5 px-3">Diện Tích (ha)</th>
                            <th className="py-2.5 px-3">Khung Mùa Vụ</th>
                            <th className="py-2.5 px-3 text-right">Sản Lượng Dự Kiến</th>
                            <th className="py-2.5 px-3 text-center">Hệ Số Nhu Cầu</th>
                            <th className="py-2.5 px-3">Lý Do AI Đề Xuất</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-xs">
                          {aiDraftItems.map((item, idx) => (
                            <tr key={`${item.productName}-${idx}`} className="hover:bg-stone-50/60 align-top">
                              <td className="py-3 px-3">
                                <div className="font-bold text-gray-900">{item.productName}</div>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      item.cropGroup === "PERENNIAL"
                                        ? "bg-amber-100 text-amber-800"
                                        : "bg-emerald-100 text-emerald-800"
                                    }`}
                                  >
                                    {item.cropGroupLabel}
                                  </span>
                                  {item.newlyDetected && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
                                      Mới thêm
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="0.1"
                                    min="0.1"
                                    value={item.allocatedHectares}
                                    onChange={(e) => updateAiDraftHa(idx, Number(e.target.value))}
                                    className="w-16 px-2 py-1 border border-gray-300 rounded-lg font-mono font-bold text-right bg-white"
                                  />
                                  <span className="text-gray-500 font-semibold">ha</span>
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="flex items-center gap-1">
                                  <select
                                    value={item.startMonth}
                                    onChange={(e) => updateAiDraftMonths(idx, Number(e.target.value), item.endMonth)}
                                    className="px-1.5 py-1 border border-gray-300 rounded-lg font-bold bg-white"
                                  >
                                    {Array.from({ length: 12 }, (_, m) => m + 1).map((m) => (
                                      <option key={m} value={m}>
                                        T{m}
                                      </option>
                                    ))}
                                  </select>
                                  <span className="text-gray-400">→</span>
                                  <select
                                    value={item.endMonth}
                                    onChange={(e) => updateAiDraftMonths(idx, item.startMonth, Number(e.target.value))}
                                    className="px-1.5 py-1 border border-gray-300 rounded-lg font-bold bg-white"
                                  >
                                    {Array.from({ length: 12 }, (_, m) => m + 1).map((m) => (
                                      <option key={m} value={m}>
                                        T{m}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="text-[10px] text-gray-500 mt-1">
                                  {item.durationMonths} tháng {item.crossYear ? "• Vắt qua năm" : ""}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono">
                                <div className="font-bold text-emerald-800">
                                  ~{item.estimatedYieldKg.toLocaleString("vi-VN")} kg
                                </div>
                                {item.estimatedYieldKg >= 1000 ? (
                                  <div className="text-[10px] text-gray-500">
                                    (~{(item.estimatedYieldKg / 1000).toFixed(1)} tấn)
                                  </div>
                                ) : (
                                  <div className="text-[10px] text-gray-500">
                                    (mức thu hoạch theo đợt)
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="font-mono font-extrabold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  ×{item.demandMultiplier.toFixed(2)}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-[11px] text-gray-700 leading-relaxed max-w-xs">
                                {item.reason}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 3. Ma trận Lịch 12 Tháng (T1 → T12) trực quan */}
                  <div className="rounded-2xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 bg-stone-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-bold text-gray-900 text-xs">
                        Ma Trận Lịch Mùa Vụ 12 Tháng (T1 → T12)
                      </h4>
                      <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-3 rounded bg-sky-200 border border-sky-400 inline-block" /> Chuẩn bị
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Chính vụ
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-3 rounded bg-amber-400 inline-block" /> Cuối mùa
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-3 rounded bg-gray-200 inline-block" /> Nghỉ / Luân canh
                        </span>
                      </div>
                    </div>
                    <div className="overflow-x-auto p-3">
                      <table className="w-full text-left border-collapse min-w-[680px]">
                        <thead>
                          <tr className="text-[10px] font-bold text-gray-500">
                            <th className="py-1.5 pr-3 w-48">Nông sản</th>
                            {Array.from({ length: 12 }, (_, m) => m + 1).map((m) => (
                              <th key={m} className="py-1.5 px-1 text-center font-mono">
                                T{m}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-[11px]">
                          {aiDraftItems.map((item, idx) => (
                            <tr key={`matrix-${item.productName}-${idx}`}>
                              <td className="py-2 pr-3 font-bold text-gray-800 truncate max-w-[190px]" title={item.productName}>
                                {item.productName}
                              </td>
                              {item.monthlyPhases.map((phase, mIdx) => {
                                const phaseCls =
                                  phase === "PEAK"
                                    ? "bg-emerald-500 text-white"
                                    : phase === "LATE"
                                    ? "bg-amber-400 text-amber-950"
                                    : phase === "PREPARE"
                                    ? "bg-sky-200 text-sky-900"
                                    : "bg-gray-100 text-gray-400";
                                const phaseLabel =
                                  phase === "PEAK"
                                    ? "Chính vụ"
                                    : phase === "LATE"
                                    ? "Cuối mùa"
                                    : phase === "PREPARE"
                                    ? "Chuẩn bị"
                                    : "Nghỉ/Luân canh";
                                return (
                                  <td key={mIdx} className="p-1">
                                    <div
                                      title={`${item.productName} - Tháng ${mIdx + 1}: ${phaseLabel}`}
                                      className={`rounded-md py-1.5 text-center text-[10px] font-bold ${phaseCls}`}
                                    >
                                      {phase === "PEAK" ? "Vụ" : phase === "LATE" ? "Cuối" : phase === "PREPARE" ? "C.Bị" : "—"}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 4. Khối Cảnh báo dồn vụ & Gợi ý luân canh / gối vụ */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-2">
                      <h5 className="font-bold text-amber-900 flex items-center gap-1.5 text-xs">
                        <AlertTriangle size={14} className="text-amber-700" /> Cảnh Báo Dồn Vụ & Lưu Ý Vận Hành
                      </h5>
                      {aiPlanData.overlapWarnings.length === 0 ? (
                        <p className="text-[11px] text-emerald-800 font-medium">
                          Lịch thu hoạch phân bổ đều qua 12 tháng, chưa ghi nhận tháng cao điểm gây quá tải nhân công hay kho lạnh.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-[11px] text-amber-900 list-disc pl-4">
                          {aiPlanData.overlapWarnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
                      <h5 className="font-bold text-emerald-900 flex items-center gap-1.5 text-xs">
                        <Sprout size={14} className="text-emerald-700" /> Gợi Ý Trồng Gối Vụ & Luân Canh Đất Trống
                      </h5>
                      {aiPlanData.rotationSuggestions.map((sug, i) => (
                        <div key={i} className="bg-white rounded-xl border border-emerald-200 p-2.5 space-y-1">
                          <div className="flex items-center justify-between font-bold text-emerald-900 text-[11px]">
                            <span>
                              {sug.windowLabel}: {sug.suggestedCrop}
                            </span>
                            <span className="font-mono text-emerald-700">{sug.suggestedHectares} ha</span>
                          </div>
                          <p className="text-[11px] text-gray-600">{sug.benefit}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-gray-200 bg-stone-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <span className="text-[11px] text-gray-500">
                    Bấm <strong>Áp Dụng Lịch Trình Này</strong> để lưu toàn bộ cấu hình mùa vụ vào hệ thống cho {aiPlanData.farmName}.
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsAiPlannerOpen(false)}
                      className="px-4 py-2 border border-gray-300 bg-white text-gray-700 font-bold text-xs rounded-xl cursor-pointer"
                    >
                      Đóng
                    </button>
                    <button
                      type="button"
                      disabled={aiApplying || aiDraftItems.length === 0}
                      onClick={() => void handleApplyAiPlan()}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <CheckCircle2 size={15} /> {aiApplying ? "Đang lưu lịch trình..." : "Áp Dụng Lịch Trình Này"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Add / Edit Crop Season */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-lg max-h-[90vh] rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col cursor-default"
          >
            <div className="bg-emerald-950 text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <CalendarRange size={18} className="text-emerald-400" />
                <h3 className="text-sm font-bold">
                  {editingSeason ? "Chỉnh Sửa Cấu Hình Mùa Vụ" : "Khai Báo Mùa Vụ Nông Sản Mới"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-emerald-300 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSeason} className="p-6 space-y-4 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Nông trại áp dụng *</label>
                  <select
                    value={formFarmCode}
                    onChange={(e) => setFormFarmCode(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white font-medium"
                  >
                    {farms.map((f) => (
                      <option key={f.code} value={f.code}>
                        {f.name} ({f.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Nhóm cây trồng</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white font-medium"
                  >
                    <option value="trai_cay">Trái cây</option>
                    <option value="rau_la">Rau ăn lá</option>
                    <option value="cu_qua">Củ quả sạch</option>
                    <option value="nam_dac_san">Nấm & Đặc sản</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-gray-700 font-bold mb-1">Tên nông sản *</label>
                <input
                  type="text"
                  required
                  list="crop-season-products"
                  value={formProductName}
                  onChange={(e) => setFormProductName(e.target.value)}
                  placeholder="VD: Dâu Tây New Zealand, Xoài Cát Chu..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
                <datalist id="crop-season-products">
                  {productNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Tháng bắt đầu *</label>
                  <select
                    value={formStartMonth}
                    onChange={(e) => setFormStartMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white font-bold"
                  >
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-gray-700 font-bold mb-1">Tháng kết thúc *</label>
                  <select
                    value={formEndMonth}
                    onChange={(e) => setFormEndMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white font-bold"
                  >
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-gray-700 font-bold mb-1">Hệ số chính vụ AI</label>
                  <input
                    type="number"
                    step="0.05"
                    min="1.0"
                    max="2.0"
                    value={formPeakMultiplier}
                    onChange={(e) => setFormPeakMultiplier(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl font-mono font-bold"
                  />
                </div>
              </div>

              {/* Live Algorithm Preview Box */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-900">
                    Kết quả tính cho Tháng {selectedMonth}:
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${SEASON_STYLE_MAP[liveModalPreview.code].pill}`}>
                    {liveModalPreview.label}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-900/90">
                  Thời gian mùa vụ: <strong>Tháng {formStartMonth} → Tháng {formEndMonth}</strong> ({liveModalPreview.durationMonths} tháng)
                  {liveModalPreview.crossYear && (
                    <span className="ml-2 font-bold text-purple-800">• Tự động nhận diện mùa vắt qua năm mới</span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-gray-700 font-bold mb-1">Ghi chú kỹ thuật canh tác</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="VD: Thời điểm bón phân, chuẩn bị cây giống, lưu ý thời tiết..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl resize-none"
                />
              </div>

              <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 font-bold rounded-xl cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Save size={14} /> {submitting ? "Đang lưu..." : "Lưu Cấu Hình Mùa Vụ"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
