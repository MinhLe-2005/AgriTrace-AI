"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldCheck,
  Sprout,
  Truck,
  Package,
  AlertTriangle,
  XCircle,
  Send,
  Upload,
  Building2,
  ShoppingBag,
  ArrowRight,
  ChevronRight,
  PencilLine,
  Image as ImageIcon,
  Trash2,
} from "lucide-react";

import { useAuthStore } from "@/stores/auth-store";
import { authService } from "@/services/auth.service";
import { verificationsService } from "@/services/verifications.service";
import { LoadingSkeleton } from "@/components/ui/states";
import { toast } from "@/stores/toast-store";
import { getApiErrorMessage } from "@/lib/api";
import { compressImageFile } from "@/utils/image-compress";
import type { VerificationRequest, VerificationType } from "@/types/verification";

const ROLE_CONFIGS: Record<
  VerificationType,
  {
    label: string;
    badgeColor: string;
    icon: typeof Sprout;
    dashboardHref: string;
    orgLabel: string;
    orgPlaceholder: string;
    docOptions: string[];
    notePlaceholder: string;
  }
> = {
  FARMER: {
    label: "Nông dân / Chủ trang trại",
    badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-300",
    icon: Sprout,
    dashboardHref: "/dashboard/farmer",
    orgLabel: "Tên Nông trại / Hợp tác xã canh tác",
    orgPlaceholder: "VD: Nông trại Xanh Đà Lạt / HTX Rau Sạch Mộc Châu",
    docOptions: [
      "Chứng nhận VietGAP",
      "Chứng nhận GlobalGAP",
      "Chứng nhận Hữu cơ (Organic)",
      "Giấy phép Hợp tác xã / Hộ nông nghiệp",
    ],
    notePlaceholder:
      "VD: Diện tích 2.5ha tại Đà Lạt, sản lượng 10 tấn/tháng (Xà lách thủy canh, Dâu tây, Cà chua bi)...",
  },
  WAREHOUSE: {
    label: "Nhân viên Kho lạnh (QC & FEFO)",
    badgeColor: "bg-blue-100 text-blue-800 border-blue-300",
    icon: Package,
    dashboardHref: "/dashboard/warehouse",
    orgLabel: "Kho lạnh đăng ký công tác / Bộ phận",
    orgPlaceholder: "VD: Kho Lạnh Trung Tâm Đà Lạt - Bộ phận Kiểm định QC",
    docOptions: [
      "Chứng chỉ Vận hành Kho lạnh & Bảo quản FEFO",
      "Hồ sơ Nhân sự / CCCD & Hợp đồng lao động",
      "Chứng nhận An toàn Vệ sinh Thực phẩm",
    ],
    notePlaceholder:
      "VD: 2 năm kinh nghiệm vận hành kho lạnh nông sản 2°C - 5°C, kiểm soát cảm biến IoT & quy trình FEFO...",
  },
  DISTRIBUTOR: {
    label: "Nhà phân phối / Đội xe lạnh",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-300",
    icon: Truck,
    dashboardHref: "/dashboard/distributor",
    orgLabel: "Tên Đội xe lạnh / Đơn vị vận chuyển",
    orgPlaceholder: "VD: Đội Xe Lạnh AgriTrans Express / Hợp tác xã Vận tải",
    docOptions: [
      "Giấy phép Kinh doanh Vận tải bằng xe ô tô",
      "Giấy Đăng kiểm Xe tải lạnh & Thiết bị giám sát nhiệt độ IoT",
      "Bằng lái xe & Hồ sơ đối tác giao nhận chặng cuối",
    ],
    notePlaceholder:
      "VD: Sở hữu 2 xe tải lạnh 1.5 - 2.5 tấn (thùng mát 2°C - 5°C), chuyên tuyến Đà Lạt - TP.HCM & nội thành...",
  },
};

export default function DashboardRedirectPage() {
  const router = useRouter();
  const { user, hasHydrated, updateUser } = useAuthStore();

  const [checking, setChecking] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<VerificationRequest[]>([]);
  const [showEditForm, setShowEditForm] = useState(false);

  // Form states for submitting / updating verification request
  const [selectedType, setSelectedType] = useState<VerificationType>("FARMER");
  const [organizationName, setOrganizationName] = useState("");
  const [documentType, setDocumentType] = useState(ROLE_CONFIGS.FARMER.docOptions[0]);
  const [documentUrl, setDocumentUrl] = useState("");
  const [uploadedDocName, setUploadedDocName] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const routeByRoles = (roles: string[]) => {
    if (roles.includes("ADMIN")) {
      router.replace("/dashboard/admin");
      return true;
    }
    if (roles.includes("FARMER")) {
      router.replace("/dashboard/farmer");
      return true;
    }
    if (roles.includes("WAREHOUSE") || roles.includes("WAREHOUSE_STAFF")) {
      router.replace("/dashboard/warehouse");
      return true;
    }
    if (roles.includes("DISTRIBUTOR")) {
      router.replace("/dashboard/distributor");
      return true;
    }
    return false;
  };

  async function syncStatus(showToast = false) {
    if (!user) return;
    if (showToast) setRefreshing(true);
    try {
      // 1. Kiểm tra hồ sơ người dùng mới nhất từ Backend (nếu Admin vừa duyệt thì roles đã có quyền mới)
      const latestProfile = await authService.getMe().catch(() => null);
      if (latestProfile && latestProfile.roles) {
        updateUser({
          roles: latestProfile.roles,
          companyName: latestProfile.companyName,
          phone: latestProfile.phone,
        });
        if (routeByRoles(latestProfile.roles)) {
          if (showToast) {
            toast.success("Hồ sơ của bạn đã được phê duyệt! Đang chuyển vào bảng điều khiển vị trí...");
          }
          return;
        }
      }

      // 2. Lấy danh sách hồ sơ xác minh vị trí của người dùng
      const myReqs = await verificationsService.myRequests(user.email);
      setRequests(myReqs || []);
      if (myReqs && myReqs.length > 0) {
        const latest = myReqs[0];
        setSelectedType(latest.type);
        setOrganizationName(latest.organizationName || "");
        setDocumentType(latest.documentType || ROLE_CONFIGS[latest.type]?.docOptions[0] || "");
        setDocumentUrl(latest.documentUrl || "");
        setNote(latest.note || "");
        if (showToast) {
          if (latest.status === "PENDING" || latest.status === "UNDER_REVIEW") {
            toast.info("Hồ sơ của bạn vẫn đang trong quá trình thẩm định bởi Ban Quản Trị.");
          } else if (latest.status === "REJECTED" || latest.status === "CHANGES_REQUESTED") {
            toast.info("Ban Quản Trị đã phản hồi hồ sơ của bạn. Vui lòng xem lý do bên dưới.");
          }
        }
      }
    } catch {
      // ignore
    } finally {
      setChecking(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (routeByRoles(user.roles || [])) {
      return;
    }
    void syncStatus(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHydrated, user?.id]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 900, 0.78);
      setDocumentUrl(dataUrl);
      setUploadedDocName(file.name);
      toast.success(`Đã đính kèm ảnh minh chứng: ${file.name}`);
    } catch {
      toast.error("Không thể tải ảnh. Vui lòng chọn tệp JPG/PNG hợp lệ.");
    }
  }

  async function handleSubmitDossier(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!organizationName.trim()) {
      toast.error("Vui lòng nhập tên đơn vị / nông trại / kho lạnh / đội xe.");
      return;
    }
    if (!documentUrl.trim()) {
      toast.error("Vui lòng nhập mã số chứng chỉ / link tài liệu hoặc tải ảnh hồ sơ.");
      return;
    }
    if (!note.trim()) {
      toast.error("Vui lòng nhập mô tả năng lực / kinh nghiệm.");
      return;
    }

    setSubmitting(true);
    try {
      const submitted = await verificationsService.submit({
        type: selectedType,
        organizationName: organizationName.trim(),
        documentType: documentType.trim(),
        documentUrl: documentUrl.trim(),
        note: note.trim(),
        subjectEmail: user.email,
      });
      setRequests((prev) => [submitted, ...prev.filter((r) => r.id !== submitted.id)]);
      setShowEditForm(false);
      toast.success("Đã gửi hồ sơ xác minh vị trí tới Ban Quản Trị thành công!");
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  if (!hasHydrated || checking) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4 text-center">
        <LoadingSkeleton rows={4} />
        <p className="text-xs text-gray-400 mt-4">
          Đang kiểm tra phân quyền vị trí và trạng thái phê duyệt hồ sơ của bạn...
        </p>
      </div>
    );
  }

  const latestRequest = requests[0] || null;
  const activeRoleCfg = ROLE_CONFIGS[latestRequest?.type || selectedType] || ROLE_CONFIGS.FARMER;
  const RoleIcon = activeRoleCfg.icon;
  const docOptions = Array.from(
    new Set([
      ...ROLE_CONFIGS[selectedType].docOptions,
      ...(documentType.trim() ? [documentType.trim()] : []),
    ])
  );
  const isImageProof = documentUrl.startsWith("data:image/");

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-8">
      {/* Breadcrumb & Storefront-Matched Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E4DFD5] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500">
            <Link href="/" className="hover:text-[#166534] transition-colors">
              Trang chủ
            </Link>
            <ChevronRight size={13} className="text-stone-400" />
            <Link href="/dashboard/customer" className="hover:text-[#166534] transition-colors">
              Tài khoản của tôi
            </Link>
            <ChevronRight size={13} className="text-stone-400" />
            <span className="text-[#16261E] font-semibold">Hồ sơ đăng ký đối tác</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#16261E] tracking-tight">
              {latestRequest ? "Hồ Sơ Đăng Ký Đối Tác" : "Đăng Ký Trở Thành Đối Tác"}
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-[#166534]">
              <ShieldCheck size={13} />
              Xác minh chuỗi cung ứng
            </span>
          </div>
          <p className="text-xs sm:text-sm text-stone-600 max-w-2xl leading-relaxed">
            Theo dõi tiến độ thẩm định hoặc bổ sung thông tin hồ sơ{" "}
            <span className="font-semibold text-[#16261E]">Nông trại, Kho lạnh & Đội xe vận chuyển</span>. Trong lúc chờ duyệt, tài khoản của bạn vẫn mua sắm bình thường.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/dashboard/customer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4DFD5] bg-white hover:bg-[#F6F3EC] px-3.5 py-2 text-xs font-semibold text-[#16261E] transition-colors"
          >
            <ShoppingBag size={14} className="text-[#166534]" />
            <span>Đơn mua & Tài khoản</span>
          </Link>
          {latestRequest && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void syncStatus(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#166534] hover:bg-[#14532d] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
              <span>{refreshing ? "Đang kiểm tra..." : "Cập nhật kết quả duyệt"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Progress Stepper */}
      {latestRequest && (
        <div className="rounded-2xl border border-[#E4DFD5] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-stone-500">
              Tiến trình xét duyệt hồ sơ
            </h2>
            <span className="text-[11px] text-stone-400">
              Mã hồ sơ #{latestRequest.id}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-[10px] font-bold uppercase text-emerald-700">Bước 1</div>
                <div className="text-xs font-bold text-[#16261E]">Xác thực tài khoản</div>
                <div className="text-[11px] text-emerald-700">Đã hoàn tất</div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-[10px] font-bold uppercase text-emerald-700">Bước 2</div>
                <div className="text-xs font-bold text-[#16261E]">Gửi hồ sơ năng lực</div>
                <div className="text-[11px] text-emerald-700">Đã tiếp nhận</div>
              </div>
            </div>

            <div
              className={`flex items-center gap-3 rounded-xl border p-3.5 ${
                latestRequest.status === "APPROVED"
                  ? "border-emerald-200 bg-emerald-50/50"
                  : latestRequest.status === "REJECTED" || latestRequest.status === "CHANGES_REQUESTED"
                  ? "border-rose-200 bg-rose-50/60"
                  : "border-amber-200 bg-amber-50/70"
              }`}
            >
              {latestRequest.status === "APPROVED" ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              ) : latestRequest.status === "REJECTED" ? (
                <XCircle className="h-5 w-5 text-rose-600 shrink-0" />
              ) : latestRequest.status === "CHANGES_REQUESTED" ? (
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              ) : (
                <Clock className="h-5 w-5 text-amber-600 shrink-0" />
              )}
              <div>
                <div className="text-[10px] font-bold uppercase text-stone-500">Bước 3</div>
                <div className="text-xs font-bold text-[#16261E]">Ban Quản Trị duyệt</div>
                <div className="text-[11px] font-semibold text-stone-700">
                  {latestRequest.status === "APPROVED"
                    ? "Đã phê duyệt"
                    : latestRequest.status === "REJECTED"
                    ? "Chưa phê duyệt"
                    : latestRequest.status === "CHANGES_REQUESTED"
                    ? "Cần bổ sung hồ sơ"
                    : "Đang chờ xét duyệt"}
                </div>
              </div>
            </div>

            <div
              className={`flex items-center gap-3 rounded-xl border p-3.5 ${
                latestRequest.status === "APPROVED"
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-[#E4DFD5] bg-[#FBF9F5]"
              }`}
            >
              <RoleIcon
                className={`h-5 w-5 shrink-0 ${
                  latestRequest.status === "APPROVED" ? "text-emerald-700" : "text-stone-400"
                }`}
              />
              <div>
                <div className="text-[10px] font-bold uppercase text-stone-500">Bước 4</div>
                <div className="text-xs font-bold text-[#16261E]">Mở cổng làm việc</div>
                <div className="text-[11px] text-stone-500">
                  {latestRequest.status === "APPROVED" ? "Đã kích hoạt" : "Chờ duyệt bước 3"}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Dossier Details Card */}
      {latestRequest && !showEditForm ? (
        <div className="rounded-2xl border border-[#E4DFD5] bg-white p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4DFD5]/70 pb-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200 text-[#166534]">
                <RoleIcon size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-base sm:text-lg font-bold text-[#16261E]">
                    {ROLE_CONFIGS[latestRequest.type]?.label || latestRequest.type}
                  </h3>
                  <span
                    className={`rounded-full px-3 py-0.5 text-xs font-bold border ${
                      latestRequest.status === "PENDING" || latestRequest.status === "UNDER_REVIEW"
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : latestRequest.status === "APPROVED"
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-rose-50 text-rose-700 border-rose-200"
                    }`}
                  >
                    {latestRequest.status === "PENDING" || latestRequest.status === "UNDER_REVIEW"
                      ? "Đang chờ phê duyệt"
                      : latestRequest.status === "APPROVED"
                      ? "Đã phê duyệt"
                      : latestRequest.status === "CHANGES_REQUESTED"
                      ? "Yêu cầu bổ sung hồ sơ"
                      : "Chưa được phê duyệt"}
                  </span>
                </div>
                <p className="text-xs text-stone-500 mt-1">
                  Ngày gửi hồ sơ: {new Date(latestRequest.createdAt).toLocaleString("vi-VN")}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowEditForm(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] hover:bg-[#F6F3EC] px-3.5 py-2 text-xs font-semibold text-[#16261E] transition-colors cursor-pointer"
            >
              <PencilLine size={14} className="text-[#166534]" />
              <span>
                {latestRequest.status === "REJECTED" || latestRequest.status === "CHANGES_REQUESTED"
                  ? "Chỉnh sửa & Nộp lại hồ sơ"
                  : "Chỉnh sửa thông tin hồ sơ"}
              </span>
            </button>
          </div>

          {/* Decision Feedback from Admin if any */}
          {latestRequest.decisionReason && (
            <div
              className={`rounded-xl border p-4 text-xs ${
                latestRequest.status === "APPROVED"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              <div className="font-bold uppercase tracking-wider mb-1">
                Phản hồi từ Ban Quản Trị AgriTrace
              </div>
              <p className="text-sm font-medium">{latestRequest.decisionReason}</p>
            </div>
          )}

          {/* Dossier Fields Summary */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl bg-[#FBF9F5] p-4 border border-[#E4DFD5]/80">
              <div className="text-stone-500 font-semibold uppercase text-[10px] tracking-wide">
                Đơn vị / Nông trại / Kho / Đội xe
              </div>
              <div className="text-[#16261E] font-bold text-sm mt-1">
                {latestRequest.organizationName}
              </div>
            </div>

            <div className="rounded-xl bg-[#FBF9F5] p-4 border border-[#E4DFD5]/80">
              <div className="text-stone-500 font-semibold uppercase text-[10px] tracking-wide">
                Loại giấy tờ / Chứng chỉ xác minh
              </div>
              <div className="text-[#16261E] font-bold text-sm mt-1">
                {latestRequest.documentType}
              </div>
            </div>

            <div className="rounded-xl bg-[#FBF9F5] p-4 border border-[#E4DFD5]/80 md:col-span-2">
              <div className="text-stone-500 font-semibold uppercase text-[10px] tracking-wide mb-2">
                Tài liệu / Hình ảnh minh chứng đã đính kèm
              </div>
              {latestRequest.documentUrl.startsWith("data:image/") ? (
                <div className="inline-block rounded-xl border border-[#E4DFD5] bg-white p-2 shadow-xs">
                  <img
                    src={latestRequest.documentUrl}
                    alt="Chứng chỉ xác minh"
                    className="max-h-64 w-auto max-w-full rounded-lg object-contain"
                  />
                </div>
              ) : (
                <div className="text-[#166534] font-semibold break-all bg-white rounded-lg border border-[#E4DFD5] px-3 py-2">
                  {latestRequest.documentUrl}
                </div>
              )}
            </div>

            {latestRequest.note && (
              <div className="rounded-xl bg-[#FBF9F5] p-4 border border-[#E4DFD5]/80 md:col-span-2">
                <div className="text-stone-500 font-semibold uppercase text-[10px] tracking-wide">
                  Mô tả năng lực & Khu vực hoạt động
                </div>
                <div className="text-stone-700 mt-1.5 whitespace-pre-line leading-relaxed text-xs sm:text-sm">
                  {latestRequest.note}
                </div>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E4DFD5]/70">
            <p className="text-xs text-stone-500">
              {latestRequest.status === "APPROVED"
                ? "Hồ sơ của bạn đã được phê duyệt. Bạn có thể vào cổng đối tác để bắt đầu làm việc."
                : "Trong thời gian chờ Ban Quản Trị xét duyệt, bạn vẫn có thể mua sắm nông sản bình thường."}
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/products"
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-[#166534] hover:bg-emerald-100 transition-colors"
              >
                <ShoppingBag size={14} />
                <span>Tiếp tục mua sắm</span>
              </Link>
              {latestRequest.status === "APPROVED" && (
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void syncStatus(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#166534] hover:bg-[#14532d] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  <span>Vào cổng đối tác</span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Form gửi mới hoặc cập nhật hồ sơ đối tác */
        <form
          onSubmit={handleSubmitDossier}
          className="rounded-2xl border border-[#E4DFD5] bg-white p-6 shadow-xs space-y-6"
        >
          <div className="flex items-center justify-between border-b border-[#E4DFD5]/70 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#166534] flex items-center justify-center">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#16261E]">
                  {latestRequest ? "Cập Nhật Thông Tin Hồ Sơ Đối Tác" : "Chọn Vai Trò & Gửi Hồ Sơ Xét Duyệt"}
                </h2>
                <p className="text-xs text-stone-500">
                  Điền đầy đủ thông tin đơn vị và đính kèm chứng từ để Ban Quản Trị phê duyệt nhanh hơn.
                </p>
              </div>
            </div>
            {latestRequest && (
              <button
                type="button"
                onClick={() => setShowEditForm(false)}
                className="rounded-lg border border-[#E4DFD5] bg-[#FBF9F5] hover:bg-[#F6F3EC] px-3 py-1.5 text-xs font-semibold text-stone-600 hover:text-[#16261E] transition-colors cursor-pointer"
              >
                Quay lại xem hồ sơ
              </button>
            )}
          </div>

          {/* Chọn vai trò muốn ứng tuyển */}
          <div>
            <label className="block text-xs font-bold text-[#16261E] mb-2">
              Vai trò tham gia chuỗi cung ứng <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(["FARMER", "WAREHOUSE", "DISTRIBUTOR"] as VerificationType[]).map((typeKey) => {
                const cfg = ROLE_CONFIGS[typeKey];
                const Icon = cfg.icon;
                const active = selectedType === typeKey;
                return (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => {
                      setSelectedType(typeKey);
                      setDocumentType(cfg.docOptions[0]);
                    }}
                    className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? "border-[#166534] bg-emerald-50/70 ring-2 ring-[#166534]/15"
                        : "border-[#E4DFD5] bg-[#FBF9F5]/50 hover:border-emerald-300"
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        active ? "bg-[#166534] text-white" : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      <Icon size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#16261E]">{cfg.label}</div>
                      <div className="text-[11px] text-stone-500 mt-0.5">Xét duyệt hồ sơ</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#16261E] mb-1.5">
                {ROLE_CONFIGS[selectedType].orgLabel} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Building2 className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder={ROLE_CONFIGS[selectedType].orgPlaceholder}
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5]/60 focus:bg-white text-xs sm:text-sm text-[#16261E] outline-none focus:border-[#166534] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#16261E] mb-1.5">
                Loại chứng chỉ / Giấy tờ xác minh <span className="text-rose-500">*</span>
              </label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5]/60 focus:bg-white text-xs sm:text-sm text-[#16261E] outline-none focus:border-[#166534] transition-colors"
              >
                {docOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 space-y-2.5">
              <label className="block text-xs font-bold text-[#16261E]">
                Mã số giấy phép / Link hồ sơ hoặc Ảnh chụp minh chứng <span className="text-rose-500">*</span>
              </label>

              {isImageProof ? (
                <div className="rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3.5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div className="rounded-lg border border-[#E4DFD5] bg-white p-1.5 shrink-0">
                    <img
                      src={documentUrl}
                      alt="Ảnh chứng minh đã đính kèm"
                      className="h-24 w-24 object-contain rounded"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#166534]">
                      <ImageIcon size={14} />
                      <span>{uploadedDocName || "Đã đính kèm ảnh giấy tờ minh chứng"}</span>
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Bạn có thể thay thế bằng ảnh khác hoặc xóa ảnh để nhập mã số chứng chỉ / đường dẫn tài liệu.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#166534] hover:bg-[#14532d] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer transition-colors"
                      >
                        <Upload size={13} />
                        <span>Đổi ảnh khác</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDocumentUrl("");
                          setUploadedDocName(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-700 cursor-pointer transition-colors"
                      >
                        <Trash2 size={13} />
                        <span>Xóa ảnh</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={documentUrl}
                    onChange={(e) => {
                      setUploadedDocName(null);
                      setDocumentUrl(e.target.value);
                    }}
                    placeholder="Nhập số hiệu chứng nhận VietGAP / Link tài liệu hoặc bấm Tải ảnh..."
                    className="flex-1 h-11 px-3.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5]/60 focus:bg-white text-xs sm:text-sm text-[#16261E] outline-none focus:border-[#166534] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 h-11 rounded-xl bg-[#166534] hover:bg-[#14532d] text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <Upload size={14} />
                    <span>Tải ảnh minh chứng</span>
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[#16261E] mb-1.5">
                Mô tả năng lực / Kinh nghiệm / Khu vực hoạt động <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={ROLE_CONFIGS[selectedType].notePlaceholder}
                className="w-full p-3.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5]/60 focus:bg-white text-xs sm:text-sm text-[#16261E] outline-none focus:border-[#166534] transition-colors"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[#E4DFD5]/70">
            {latestRequest && (
              <button
                type="button"
                onClick={() => setShowEditForm(false)}
                className="rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] hover:bg-[#F6F3EC] px-4 py-2.5 text-xs font-semibold text-stone-700 cursor-pointer transition-colors"
              >
                Hủy chỉnh sửa
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#166534] hover:bg-[#14532d] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <Send size={15} />
              <span>
                {submitting
                  ? "Đang gửi hồ sơ..."
                  : latestRequest
                  ? "Lưu & Gửi Lại Hồ Sơ"
                  : "Gửi Hồ Sơ Xét Duyệt"}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
