"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Award,
  Building2,
  CheckCircle2,
  Home,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  Sprout,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import { getApiErrorMessage } from "@/lib/api";
import { authService } from "@/services/auth.service";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";
import { compressAvatarImage, formatBytes } from "@/utils/image-compress";

interface FarmerProfileStats {
  farmsCount: number;
  batchesCount: number;
  productsCount: number;
  certsCount: number;
}

/**
 * Giao diện Hồ Sơ Cá Nhân dành cho Chủ Vườn (Farmer).
 * Hỗ trợ tải ảnh đại diện (nén WebP 360x360), cập nhật thông tin cá nhân, đổi mật khẩu
 * và lưu trực tiếp toàn bộ dữ liệu xuống PostgreSQL database.
 */
export function FarmerProfilePanel({ stats }: { stats: FarmerProfileStats }) {
  const { user, updateUser } = useAuthStore();
  const [fullName, setFullName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [companyName, setCompanyName] = useState(user?.companyName ?? "");
  const [address, setAddress] = useState(user?.address ?? "");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(user?.avatarUrl ?? null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [compressionInfo, setCompressionInfo] = useState<{
    original: string;
    compressed: string;
    saved: number;
  } | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Đồng bộ dữ liệu hồ sơ mới nhất từ database khi mở tab Hồ Sơ
  useEffect(() => {
    let active = true;
    authService
      .getMe()
      .then((freshUser) => {
        if (!active) return;
        updateUser(freshUser);
      })
      .catch(() => {
        // Giữ nguyên dữ liệu hiện có trong store nếu API tạm thời chưa phản hồi
      });
    return () => {
      active = false;
    };
  }, [updateUser]);

  // Cập nhật các ô nhập liệu và avatar khi thông tin user trong store thay đổi
  useEffect(() => {
    setFullName(user?.name ?? "");
    setPhone(user?.phone ?? "");
    setCompanyName(user?.companyName ?? "");
    setAddress(user?.address ?? "");
    setAvatarPreview(user?.avatarUrl ?? null);
  }, [user]);

  // Nén ảnh đại diện xuống WebP 360x360 và lưu trực tiếp vào database
  async function handleAvatarUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const res = await compressAvatarImage(file, 360, 360, 0.82);
      setAvatarPreview(res.dataUrl);
      setCompressionInfo({
        original: formatBytes(res.originalSize),
        compressed: formatBytes(res.compressedSize),
        saved: Math.max(0, Math.round((1 - res.compressedSize / Math.max(1, res.originalSize)) * 100)),
      });

      const updated = await authService.updateProfile({
        fullName: (fullName.trim() || user?.name || user?.email || "Chủ Vườn").trim(),
        phone: phone.trim(),
        companyName: companyName.trim(),
        address: address.trim(),
        avatarUrl: res.dataUrl,
      });
      updateUser(updated);
      toast.success("Đã nén và lưu ảnh đại diện vào hệ thống!");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Không thể tải hoặc lưu ảnh đại diện."));
    } finally {
      setIsCompressing(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  }

  // Gỡ ảnh đại diện và cập nhật về null trong database
  async function handleRemoveAvatar() {
    setIsCompressing(true);
    try {
      const updated = await authService.updateProfile({
        fullName: (fullName.trim() || user?.name || user?.email || "Chủ Vườn").trim(),
        phone: phone.trim(),
        companyName: companyName.trim(),
        address: address.trim(),
        avatarUrl: "",
      });
      setAvatarPreview(null);
      setCompressionInfo(null);
      updateUser({ ...updated, avatarUrl: undefined });
      toast.success("Đã gỡ ảnh đại diện và lưu vào hệ thống.");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Không thể gỡ ảnh đại diện."));
    } finally {
      setIsCompressing(false);
    }
  }

  // Lưu thông tin hồ sơ cá nhân của Chủ Vườn vào PostgreSQL
  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fullName.trim()) {
      toast.error("Vui lòng nhập họ và tên chủ vườn.");
      return;
    }
    setIsSavingProfile(true);
    const payload = {
      fullName: fullName.trim(),
      phone: phone.trim(),
      companyName: companyName.trim(),
      address: address.trim(),
      ...(avatarPreview !== null ? { avatarUrl: avatarPreview } : {}),
    };
    try {
      const updated = await authService.updateProfile(payload);
      updateUser(updated);
      toast.success("Đã cập nhật hồ sơ chủ vườn vào cơ sở dữ liệu!");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Không thể cập nhật hồ sơ chủ vườn."));
    } finally {
      setIsSavingProfile(false);
    }
  }

  // Đổi mật khẩu đăng nhập
  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentPassword || !newPassword) {
      toast.error("Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.");
      return;
    }
    if (newPassword.length < 6) {
      toast.error("Mật khẩu mới cần có ít nhất 6 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Mật khẩu xác nhận không khớp.");
      return;
    }
    setIsChangingPassword(true);
    try {
      await authService.changePassword({
        email: user?.email ?? "",
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Đã đổi mật khẩu tài khoản thành công!");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Không thể đổi mật khẩu."));
    } finally {
      setIsChangingPassword(false);
    }
  }

  const initials = (user?.name || user?.email || "F")
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  const usernameDisplay = user?.email?.split("@")[0] || "farmer";

  return (
    <div className="space-y-6">
      {/* Thẻ tóm tắt tài khoản & quy mô sản xuất của Chủ Vườn */}
      <div className="bento-card p-6 flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          {avatarPreview || user?.avatarUrl ? (
            <img
              src={avatarPreview || user?.avatarUrl}
              alt={user?.name || "Avatar"}
              className="w-14 h-14 rounded-2xl object-cover border-2 border-[#166534] shadow-sm"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-[#166534] text-white font-serif font-bold text-lg flex items-center justify-center shadow-sm">
              {initials || "F"}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-serif font-bold text-lg text-[#16261E]">
                {user?.name || "Chủ Vườn AgriTrace"}
              </h2>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#166534] border border-emerald-200">
                Nông dân / Chủ vườn (FARMER)
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-1 flex items-center gap-1.5">
              <Mail size={13} /> {user?.email || "Chưa có email"}
            </p>
            {(user?.companyName || user?.phone) && (
              <p className="text-xs text-stone-600 mt-1 flex flex-wrap items-center gap-3">
                {user?.companyName && (
                  <span className="flex items-center gap-1">
                    <Building2 size={13} className="text-[#166534]" /> {user.companyName}
                  </span>
                )}
                {user?.phone && (
                  <span className="flex items-center gap-1">
                    <Phone size={13} className="text-[#166534]" /> {user.phone}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        {/* Thống kê nhanh gắn với dữ liệu thực tế của Chủ Vườn */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div className="px-4 py-2.5 rounded-2xl bg-[#F6F3EC] border border-[#E4DFD5]">
            <div className="flex items-center justify-center gap-1 text-[11px] text-stone-500 font-semibold">
              <Home size={13} className="text-[#166534]" /> Nông trại
            </div>
            <div className="font-mono font-bold text-base text-[#16261E] mt-0.5">{stats.farmsCount}</div>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-[#F6F3EC] border border-[#E4DFD5]">
            <div className="flex items-center justify-center gap-1 text-[11px] text-stone-500 font-semibold">
              <Package size={13} className="text-[#166534]" /> Lô thu hoạch
            </div>
            <div className="font-mono font-bold text-base text-[#16261E] mt-0.5">{stats.batchesCount}</div>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-[#F6F3EC] border border-[#E4DFD5]">
            <div className="flex items-center justify-center gap-1 text-[11px] text-stone-500 font-semibold">
              <Sprout size={13} className="text-[#166534]" /> Sản phẩm
            </div>
            <div className="font-mono font-bold text-base text-[#16261E] mt-0.5">{stats.productsCount}</div>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-[#F6F3EC] border border-[#E4DFD5]">
            <div className="flex items-center justify-center gap-1 text-[11px] text-stone-500 font-semibold">
              <Award size={13} className="text-[#166534]" /> Chứng nhận
            </div>
            <div className="font-mono font-bold text-base text-[#16261E] mt-0.5">{stats.certsCount}</div>
          </div>
        </div>
      </div>

      {/* Hai cột: Thông tin hồ sơ cá nhân & Đổi mật khẩu */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="bento-card overflow-hidden">
          <div className="p-5 border-b border-[#E4DFD5]">
            <h3 className="font-serif font-bold text-sm text-[#16261E] flex items-center gap-2">
              <UserRound size={17} className="text-[#166534]" /> Thông tin hồ sơ cá nhân
            </h3>
            <p className="text-xs text-stone-500 mt-1">
              Quản lý ảnh đại diện, thông tin tài khoản và địa chỉ liên hệ của Chủ Vườn (đồng bộ trực tiếp với Database).
            </p>
          </div>

          <div className="p-5 space-y-5 text-xs">
            {/* Khối tải & nén ảnh đại diện */}
            <div className="p-4 rounded-2xl bg-[#F6F3EC]/70 border border-[#E4DFD5] flex flex-col sm:flex-row items-center sm:items-start gap-4">
              <div className="relative shrink-0">
                {avatarPreview || user?.avatarUrl ? (
                  <img
                    src={avatarPreview || user?.avatarUrl}
                    alt={user?.name || "Avatar"}
                    className="w-20 h-20 rounded-2xl object-cover border-2 border-[#166534] shadow-sm"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-emerald-700 to-emerald-900 text-white flex items-center justify-center font-bold text-2xl shadow-sm">
                    {initials || "F"}
                  </div>
                )}
                {isCompressing && (
                  <div className="absolute inset-0 bg-black/60 rounded-2xl flex items-center justify-center text-white">
                    <RefreshCw size={20} className="animate-spin" />
                  </div>
                )}
              </div>

              <div className="space-y-2 flex-1 text-center sm:text-left">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={isCompressing}
                    className="px-4 py-2 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                  >
                    <Upload size={14} />
                    <span>{isCompressing ? "Đang xử lý..." : "Tải ảnh đại diện mới"}</span>
                  </button>

                  {(avatarPreview || user?.avatarUrl) && (
                    <button
                      type="button"
                      onClick={handleRemoveAvatar}
                      disabled={isCompressing}
                      className="px-3.5 py-2 rounded-xl bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 size={13} className="text-red-500" />
                      <span>Gỡ ảnh</span>
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-stone-500">
                  Định dạng hỗ trợ: JPG, PNG, WebP. Hệ thống tự động nén bằng HTML5 Canvas xuống WebP 360×360 và lưu vào cơ sở dữ liệu.
                </p>

                {compressionInfo && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                    <CheckCircle2 size={13} className="text-emerald-600" />
                    <span>
                      Đã nén tối ưu: {compressionInfo.original} ➔ {compressionInfo.compressed} (Tiết kiệm {compressionInfo.saved}%)
                    </span>
                  </div>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Họ và tên *</label>
                  <div className="relative">
                    <UserRound size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nhập họ và tên"
                      className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Tên tài khoản (Username)</label>
                  <input
                    type="text"
                    disabled
                    value={usernameDisplay}
                    className="w-full h-10 px-3 border border-stone-200 rounded-xl bg-stone-100 text-stone-500 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Địa chỉ Email</label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                    <input
                      type="email"
                      disabled
                      value={user?.email ?? ""}
                      className="w-full h-10 pl-9 pr-3 border border-stone-200 rounded-xl bg-stone-100 text-stone-500 cursor-not-allowed"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Số điện thoại</label>
                  <div className="relative">
                    <Phone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="09xx xxx xxx"
                      className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">Tên trang trại / Hợp tác xã</label>
                <div className="relative">
                  <Building2 size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="VD: HTX Nông Sản Sạch Đà Lạt"
                    className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">Địa chỉ liên hệ</label>
                <div className="relative">
                  <MapPin size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Thôn / Xã, Huyện, Tỉnh"
                    className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingProfile}
                className="px-4 py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
              >
                <Save size={15} />
                {isSavingProfile ? "Đang lưu..." : "Lưu thông tin hồ sơ"}
              </button>
            </form>
          </div>
        </section>

        <section className="bento-card overflow-hidden">
          <div className="p-5 border-b border-[#E4DFD5]">
            <h3 className="font-serif font-bold text-sm text-[#16261E] flex items-center gap-2">
              <KeyRound size={17} className="text-[#166534]" /> Bảo mật & Đổi mật khẩu
            </h3>
            <p className="text-xs text-stone-500 mt-1">
              Cập nhật mật khẩu định kỳ để bảo vệ dữ liệu nông trại và lô thu hoạch của bạn.
            </p>
          </div>
          <form onSubmit={handleChangePassword} className="p-5 space-y-4 text-xs">
            <div>
              <label className="block font-bold text-stone-700 mb-1">Mật khẩu hiện tại *</label>
              <div className="relative">
                <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Nhập mật khẩu hiện tại"
                  autoComplete="current-password"
                  className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-stone-700 mb-1">Mật khẩu mới *</label>
              <div className="relative">
                <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  autoComplete="new-password"
                  className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-stone-700 mb-1">Xác nhận mật khẩu mới *</label>
              <div className="relative">
                <ShieldCheck size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  autoComplete="new-password"
                  className="w-full h-10 pl-9 pr-3 border border-stone-300 rounded-xl bg-white outline-none focus:border-[#166534]"
                />
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-900 flex items-start gap-2">
              <ShieldCheck size={15} className="shrink-0 mt-0.5 text-[#166534]" />
              Mật khẩu mới cần có tối thiểu 6 ký tự. Không chia sẻ mật khẩu tài khoản Chủ Vườn cho người khác.
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
              className="px-4 py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
            >
              <KeyRound size={15} />
              {isChangingPassword ? "Đang đổi mật khẩu..." : "Đổi mật khẩu"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
