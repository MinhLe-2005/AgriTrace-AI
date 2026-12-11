"use client";

import { useEffect, useState } from "react";
import { Flag, Headset, ShieldAlert, X } from "lucide-react";
import { orderChatService, type ChatChannel, type OrderMessage } from "@/services/order-chat.service";
import { toast } from "@/stores/toast-store";
import { getApiErrorMessage } from "@/lib/api";

export type ReportChatMode = "REPORT" | "CONTACT";

interface ReportChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderCode: string;
  reporterRole: "CUSTOMER" | "FARMER" | "DISTRIBUTOR";
  reporterName?: string;
  reporterEmail?: string;
  sourceChannel: "SHOP" | "DELIVERY";
  initialMode?: ReportChatMode;
  reportedMessage?: OrderMessage | null;
  onSuccess: (adminChannel: ChatChannel) => void;
}

const REASONS_BY_ROLE: Record<"CUSTOMER" | "FARMER" | "DISTRIBUTOR", string[]> = {
  CUSTOMER: [
    "Đối tác dùng ngôn từ thiếu chuẩn mực / xúc phạm",
    "Gợi ý giao dịch ngoài sàn / chuyển khoản riêng",
    "Hứa hẹn sai sự thật hoặc né tránh xử lý đơn hàng",
    "Phục vụ / giao nhận không đúng cam kết chuỗi lạnh",
  ],
  FARMER: [
    "Khách hàng dùng ngôn từ xúc phạm / thiếu tôn trọng",
    "Khách đòi hoàn tiền hoặc thương lượng bất hợp lý ngoài quy định",
    "Nghi ngờ spam, quấy rối hoặc khiếu nại sai sự thật",
    "Cần Admin đối soát hỗ trợ xử lý đơn hàng",
  ],
  DISTRIBUTOR: [
    "Khách hàng gây khó khăn hoặc có lời lẽ thiếu chuẩn mực khi giao nhận",
    "Khách từ chối nhận hàng sai thỏa thuận hoặc đổi địa chỉ bất thường",
    "Cần Admin can thiệp xác minh bàn giao đơn hàng",
  ],
};

export function ReportChatModal({
  isOpen,
  onClose,
  orderCode,
  reporterRole,
  reporterName,
  reporterEmail,
  sourceChannel,
  initialMode = "REPORT",
  reportedMessage,
  onSuccess,
}: ReportChatModalProps) {
  const presets = REASONS_BY_ROLE[reporterRole];
  const [mode, setMode] = useState<ReportChatMode>(initialMode);
  const [reason, setReason] = useState<string>(presets[0]);
  const [note, setNote] = useState("");
  const [includeTranscript, setIncludeTranscript] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setReason(presets[0]);
    setNote("");
    setIncludeTranscript(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialMode, reportedMessage?.id, reporterRole]);

  if (!isOpen || !orderCode) return null;

  const sourceLabel =
    sourceChannel === "DELIVERY" ? "Hội thoại Khách hàng ↔ Giao hàng" : "Hội thoại Khách hàng ↔ Nhà vườn";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setIsSubmitting(true);
    try {
      if (mode === "REPORT") {
        const res = await orderChatService.reportChat(orderCode, {
          sourceChannel,
          reporterRole,
          reason: reason.trim() || presets[0],
          note: note.trim() || undefined,
          reportedMessageId: reportedMessage?.id,
          includeTranscript,
          reporterName,
          reporterEmail,
        });
        toast.success("Đã gửi báo cáo đoạn chat qua Quản trị viên! Bạn có thể trao đổi riêng với Admin ngay.");
        onSuccess(res.channel);
      } else {
        const res = await orderChatService.escalateToAdmin(orderCode, {
          role: reporterRole,
          reason: note.trim() || reason.trim() || `Cần Admin hỗ trợ riêng về đơn #${orderCode}`,
          customerName: reporterName,
          customerEmail: reporterEmail,
        });
        const fallbackChannel: ChatChannel =
          reporterRole === "FARMER" ? "ADMIN_FARMER" : reporterRole === "DISTRIBUTOR" ? "ADMIN_DELIVERY" : "ADMIN";
        toast.success("Đã kết nối kênh riêng với Quản trị viên (Admin)!");
        onSuccess(res.channel || fallbackChannel);
      }
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể gửi yêu cầu tới Admin. Vui lòng thử lại!"));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4 cursor-pointer"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-stone-200 space-y-4 cursor-default max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                mode === "REPORT"
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : "bg-sky-50 text-sky-700 border-sky-200"
              }`}
            >
              {mode === "REPORT" ? <Flag size={16} /> : <Headset size={16} />}
            </span>
            <div>
              <h3 className="font-bold text-sm text-stone-900">
                {mode === "REPORT" ? "Báo cáo đoạn chat gửi Admin" : "Liên hệ Quản trị viên (Admin)"}
              </h3>
              <p className="text-[11px] text-stone-500">
                Đơn #{orderCode} · {sourceLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-stone-100 text-stone-500 hover:bg-stone-200 flex items-center justify-center text-xs cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>

        <div className="grid grid-cols-2 p-1 rounded-xl bg-stone-100 text-xs">
          <button
            type="button"
            onClick={() => setMode("REPORT")}
            className={`py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
              mode === "REPORT" ? "bg-white text-rose-800 shadow-2xs" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            Báo cáo đoạn chat
          </button>
          <button
            type="button"
            onClick={() => setMode("CONTACT")}
            className={`py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
              mode === "CONTACT" ? "bg-white text-stone-900 shadow-2xs" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            Liên hệ Admin hỗ trợ
          </button>
        </div>

        {mode === "REPORT" && reportedMessage && (
          <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 text-xs space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-rose-900">
              <span>Tin nhắn đang báo cáo ({reportedMessage.senderName})</span>
              <span className="font-normal text-rose-700">
                {new Date(reportedMessage.createdAt).toLocaleTimeString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
            <p className="text-stone-700 italic line-clamp-3">&ldquo;{reportedMessage.message}&rdquo;</p>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-stone-800">
            {mode === "REPORT" ? "Lý do báo cáo đoạn chat *" : "Chủ đề cần Admin hỗ trợ *"}
          </label>
          <div className="space-y-1.5">
            {presets.map((item) => (
              <label
                key={item}
                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                  reason === item
                    ? "border-rose-300 bg-rose-50/50 text-stone-900 font-semibold"
                    : "border-stone-200 hover:bg-stone-50 text-stone-700"
                }`}
              >
                <input
                  type="radio"
                  name="reportReason"
                  checked={reason === item}
                  onChange={() => setReason(item)}
                  className="accent-rose-700"
                />
                <span>{item}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-stone-800">
            Mô tả thêm gửi qua Admin (tùy chọn)
          </label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              mode === "REPORT"
                ? "VD: Đoạn chat trên bên kia yêu cầu chuyển khoản ngoài hệ thống hoặc có thái độ không đúng..."
                : "Nhập nội dung bạn muốn trao đổi riêng với Quản trị viên..."
            }
            className="w-full p-3 rounded-xl border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-600 bg-stone-50/50"
          />
        </div>

        {mode === "REPORT" && (
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeTranscript}
              onChange={(e) => setIncludeTranscript(e.target.checked)}
              className="mt-0.5 accent-rose-700"
            />
            <span>
              <strong className="text-stone-900 block">Đính kèm trích đoạn hội thoại gần nhất gửi qua Admin</strong>
              <span className="text-[11px] text-stone-500">
                Hệ thống tự trích tối đa 8 tin nhắn gần nhất làm bằng chứng. Nội dung báo cáo gửi riêng tư tới Admin, đối phương trong đoạn chat không nhìn thấy.
              </span>
            </span>
          </label>
        )}

        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-900">
          <ShieldAlert size={14} className="shrink-0 mt-0.5 text-amber-700" />
          <span>
            Nội dung cuộc trò chuyện gốc vẫn được giữ <strong>riêng tư</strong> giữa hai bên. Admin chỉ xem được đoạn trích dẫn khi bạn chủ động gửi báo cáo này.
          </span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className={`px-4 py-2 rounded-xl text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60 ${
              mode === "REPORT" ? "bg-rose-700 hover:bg-rose-800" : "bg-stone-900 hover:bg-black"
            }`}
          >
            {isSubmitting
              ? "Đang gửi..."
              : mode === "REPORT"
              ? "Gửi báo cáo qua Admin"
              : "Mở chat riêng với Admin"}
          </button>
        </div>
      </form>
    </div>
  );
}
