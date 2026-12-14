"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, MessageSquare, RefreshCw, Send, X } from "lucide-react";
import {
  defectChatService,
  type DefectChatMessage,
} from "@/services/defect-chat.service";
import { getApiErrorMessage, resolveBackendUrl } from "@/lib/api";
import { toast } from "@/stores/toast-store";

interface DefectReconciliationChatProps {
  lotCode: string;
  viewerRole: "WAREHOUSE" | "FARMER";
  warehouseId?: string;
  partnerLabel?: string;
  initialEvidenceUrl?: string | null;
  initialDefectNote?: string | null;
  canSend?: boolean;
  onClose?: () => void;
}

function formatChatTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

export function DefectReconciliationChat({
  lotCode,
  viewerRole,
  warehouseId,
  partnerLabel,
  initialEvidenceUrl,
  initialDefectNote,
  canSend = true,
  onClose,
}: DefectReconciliationChatProps) {
  const [messages, setMessages] = useState<DefectChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [text, setText] = useState("");
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const list = await defectChatService.listMessages(lotCode);
        setMessages(list);
      } catch (err) {
        if (!silent) {
          toast.error(getApiErrorMessage(err, "Không thể tải lịch sử trao đổi đối soát"));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [lotCode]
  );

  useEffect(() => {
    void loadMessages(false);
    const timer = setInterval(() => {
      void loadMessages(true);
    }, 8000);
    return () => clearInterval(timer);
  }, [loadMessages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  async function handleFileSelect(files: FileList | null) {
    if (!files || files.length === 0) return;
    const remaining = Math.max(0, 6 - pendingImages.length);
    if (remaining === 0) {
      toast.info("Tối đa 6 ảnh bằng chứng cho mỗi tin nhắn.");
      return;
    }
    setUploading(true);
    try {
      const selected = Array.from(files).slice(0, remaining);
      const uploadedUrls: string[] = [];
      for (const file of selected) {
        const res = await defectChatService.uploadImage(file);
        if (res.url) uploadedUrls.push(res.url);
      }
      if (uploadedUrls.length > 0) {
        setPendingImages((prev) => [...prev, ...uploadedUrls]);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể tải ảnh bằng chứng lên"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSend() {
    const trimmed = text.trim();
    if (!trimmed && pendingImages.length === 0) return;
    setSending(true);
    try {
      const saved = await defectChatService.sendMessage(lotCode, {
        message: trimmed || undefined,
        imageUrls: pendingImages.length > 0 ? pendingImages : undefined,
        warehouseId,
      });
      setMessages((prev) => [...prev, saved]);
      setText("");
      setPendingImages([]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể gửi tin nhắn đối soát"));
    } finally {
      setSending(false);
    }
  }

  const isOwnMessage = (senderRole: string) =>
    viewerRole === "FARMER"
      ? senderRole === "FARMER"
      : senderRole === "WAREHOUSE" || senderRole === "ADMIN";

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-[#DCE5DE] bg-white shadow-2xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#F7FAF8] px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <MessageSquare size={14} className="text-[#166534]" />
          <span className="font-bold text-[#16261E]">
            Trao đổi đối soát lô <span className="font-mono text-[#166534]">{lotCode}</span>
          </span>
          {partnerLabel && (
            <span className="text-[11px] text-[#576B60]">· {partnerLabel}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void loadMessages(true)}
            disabled={refreshing}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-[#E4DFD5] bg-white px-2 text-[11px] font-medium text-[#576B60] hover:bg-[#F4F1EA] disabled:opacity-50"
            title="Làm mới tin nhắn"
          >
            <RefreshCw size={11} className={refreshing ? "animate-spin" : ""} />
            Làm mới
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex size-6 items-center justify-center rounded-md text-[#576B60] hover:bg-[#EFECE4] hover:text-[#16261E]"
              title="Thu gọn khung chat"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Initial KCS context strip */}
      {(initialDefectNote || initialEvidenceUrl) && (
        <div className="flex flex-wrap items-center gap-2.5 border-b border-rose-100 bg-rose-50/50 px-3 py-2 text-[11px] text-rose-900">
          {initialEvidenceUrl && (
            <button
              type="button"
              onClick={() => setLightboxUrl(resolveBackendUrl(initialEvidenceUrl))}
              className="shrink-0 overflow-hidden rounded-md border border-rose-200 bg-white"
              title="Xem ảnh KCS ban đầu"
            >
              <img
                src={resolveBackendUrl(initialEvidenceUrl)}
                alt="Ảnh KCS ban đầu"
                className="h-9 w-12 object-cover"
              />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <span className="font-semibold">Biên bản KCS ban đầu: </span>
            <span>{initialDefectNote || "Ghi nhận hàng lỗi khi kiểm nhận tại kho."}</span>
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        ref={scrollRef}
        className="max-h-64 space-y-2.5 overflow-y-auto bg-[#FBF9F5]/60 p-3"
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-[#576B60]">
            <Loader2 size={14} className="animate-spin" />
            Đang tải nội dung trao đổi...
          </div>
        ) : messages.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E4DFD5] bg-white/80 px-3 py-5 text-center text-xs text-[#576B60]">
            Chưa có tin nhắn trao đổi nào cho lô <span className="font-mono font-semibold">{lotCode}</span>.
            <br />
            {viewerRole === "FARMER"
              ? "Bạn có thể nhắn hỏi Kho hoặc gửi ảnh hàng lúc xuất vườn để đối chiếu."
              : "Bạn có thể nhắn phản hồi và đính kèm ảnh cân/hiện trường gửi trực tiếp cho Nông trại."}
          </div>
        ) : (
          messages.map((m) => {
            const mine = isOwnMessage(m.senderRole);
            const roleBadge =
              m.senderRole === "FARMER"
                ? "Nông trại"
                : m.senderRole === "ADMIN"
                  ? "Quản trị"
                  : "Thủ kho";
            return (
              <div
                key={m.id}
                className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
              >
                <div className="mb-0.5 flex items-center gap-1.5 px-1 text-[10px] text-[#576B60]">
                  <span className="font-semibold text-[#16261E]">{m.senderName}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-semibold ${
                      m.senderRole === "FARMER"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-emerald-100 text-[#166534]"
                    }`}
                  >
                    {roleBadge}
                  </span>
                  <span>{formatChatTime(m.createdAt)}</span>
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs shadow-2xs ${
                    mine
                      ? "rounded-tr-sm bg-[#166534] text-white"
                      : "rounded-tl-sm border border-[#E4DFD5] bg-white text-[#16261E]"
                  }`}
                >
                  {m.message && (
                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                      {m.message}
                    </p>
                  )}
                  {m.imageUrls && m.imageUrls.length > 0 && (
                    <div
                      className={`flex flex-wrap gap-1.5 ${m.message ? "mt-2" : ""}`}
                    >
                      {m.imageUrls.map((url, idx) => {
                        const fullUrl = resolveBackendUrl(url);
                        return (
                          <button
                            key={`${m.id}-img-${idx}`}
                            type="button"
                            onClick={() => setLightboxUrl(fullUrl)}
                            className="group relative overflow-hidden rounded-lg border border-black/10 bg-white"
                            title="Bấm để phóng to ảnh"
                          >
                            <img
                              src={fullUrl}
                              alt={`Ảnh bằng chứng ${idx + 1}`}
                              className="h-20 w-24 object-cover transition group-hover:scale-105"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      {canSend && (
        <div className="border-t border-[#EFECE4] bg-white p-2.5">
          {pendingImages.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {pendingImages.map((url, idx) => (
                <div
                  key={`pending-${idx}`}
                  className="relative overflow-hidden rounded-lg border border-[#E4DFD5]"
                >
                  <img
                    src={resolveBackendUrl(url)}
                    alt="Ảnh sắp gửi"
                    className="h-14 w-16 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingImages((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
                    title="Gỡ ảnh"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handleFileSelect(e.target.files)}
            />
            <button
              type="button"
              disabled={uploading || sending}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs font-semibold text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-50"
              title="Đính kèm ảnh bằng chứng (tối đa 6 ảnh)"
            >
              {uploading ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ImagePlus size={13} className="text-[#166534]" />
              )}
              <span className="hidden sm:inline">Ảnh</span>
            </button>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                viewerRole === "FARMER"
                  ? "Nhắn trao đổi với Kho hoặc đính kèm ảnh xuất vườn..."
                  : "Nhắn phản hồi Nông trại hoặc gửi thêm ảnh cân / hiện trường..."
              }
              className="h-8 min-w-0 flex-1 rounded-lg border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 text-xs text-[#16261E] outline-none focus:border-[#166534] focus:bg-white"
            />
            <button
              type="button"
              disabled={sending || uploading || (!text.trim() && pendingImages.length === 0)}
              onClick={() => void handleSend()}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#166534] px-3 text-xs font-semibold text-white hover:bg-[#14532D] disabled:opacity-50"
            >
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              Gửi
            </button>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-2xl bg-white p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
            >
              <X size={16} />
            </button>
            <img
              src={lightboxUrl}
              alt="Ảnh bằng chứng phóng to"
              className="max-h-[82vh] w-auto rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
