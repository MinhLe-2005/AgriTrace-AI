"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Database,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, getApiErrorMessage, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

interface RagDocumentView {
  id: string;
  sourceKey: string;
  sourceType: string;
  title: string;
  url?: string | null;
  content: string;
  contentHash: string;
  embedded: boolean;
  active: boolean;
  updatedAt?: string;
}

interface RagStats {
  pgvectorEnabled: boolean;
  embeddingDim: number;
  totalDocuments: number;
  embeddedDocuments: number;
  pendingDocuments: number;
  bySourceType: Record<string, number>;
}

interface RagSearchMatch {
  id: string;
  sourceKey: string;
  sourceType: string;
  title: string;
  url?: string | null;
  content: string;
  score: number;
  vectorMatched: boolean;
}

const SOURCE_LABELS: Record<string, string> = {
  ADMIN_FAQ: "Admin FAQ",
  FAQ: "FAQ Chính Sách",
  KNOWLEDGE: "Kiến Thức Xuất Khẩu & Mẹo",
  FARMING_TECH: "Kỹ Thuật Canh Tác",
  BLOG: "Bài Viết Blog",
  PRODUCT_GUIDE: "Hướng Dẫn Sản Phẩm",
};

export function AdminRagPanel() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [stats, setStats] = useState<RagStats | null>(null);
  const [docs, setDocs] = useState<RagDocumentView[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("/faq");
  const [sourceType, setSourceType] = useState("ADMIN_FAQ");
  const [content, setContent] = useState("");
  const [isSavingDoc, setIsSavingDoc] = useState(false);

  const [testQuery, setTestQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchMatches, setSearchMatches] = useState<RagSearchMatch[]>([]);
  const [lastUsedVector, setLastUsedVector] = useState<boolean | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [statsRes, docsRes] = await Promise.all([
        api.get<ApiResponse<RagStats>>("/rag/stats"),
        api.get<ApiResponse<RagDocumentView[]>>("/rag/documents"),
      ]);
      setStats(unpack(statsRes.data));
      setDocs(unpack(docsRes.data) || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể tải kho tri thức RAG."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleSyncAndEmbed() {
    setIsSyncing(true);
    try {
      const res = await fetch("/api/rag/sync", {
        method: "POST",
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      const data = (await res.json()) as {
        ok?: boolean;
        embeddedNow?: number;
        geminiKeyConfigured?: boolean;
        stats?: RagStats | null;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || "Không thể đồng bộ tri thức RAG.");
      }
      if (data.stats) setStats(data.stats);
      toast.success(
        `Đã đồng bộ & vector hóa ${data.embeddedNow ?? 0} tài liệu mới vào pgvector!`
      );
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi đồng bộ RAG.");
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleAddDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      toast.error("Vui lòng nhập đầy đủ tiêu đề và nội dung tri thức.");
      return;
    }
    setIsSavingDoc(true);
    try {
      await api.post<ApiResponse<RagDocumentView>>("/rag/documents", {
        title: title.trim(),
        content: content.trim(),
        url: url.trim() || "/faq",
        sourceType,
      });
      setTitle("");
      setContent("");
      await fetch("/api/rag/sync", {
        method: "POST",
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      }).catch(() => undefined);
      toast.success("Đã lưu tài liệu mới & vector hóa để AI học ngay!");
      await loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể thêm tài liệu RAG."));
    } finally {
      setIsSavingDoc(false);
    }
  }

  async function handleDeleteDoc(id: string) {
    try {
      await api.delete(`/rag/documents/${encodeURIComponent(id)}`);
      toast.success("Đã xóa tài liệu khỏi kho tri thức RAG.");
      await loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể xóa tài liệu."));
    }
  }

  async function handleTestSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!testQuery.trim()) return;
    setIsSearching(true);
    try {
      const res = await fetch("/api/rag/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: testQuery.trim(), topK: 5 }),
      });
      const json = (await res.json()) as { matches?: RagSearchMatch[]; usedVector?: boolean };
      setSearchMatches(json.matches || []);
      setLastUsedVector(Boolean(json.usedVector));
    } catch {
      toast.error("Lỗi khi kiểm tra tìm kiếm ngữ nghĩa.");
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold mb-2">
            <Database size={14} /> Hybrid RAG: Live DB + PostgreSQL pgvector (768 chiều)
          </div>
          <h2 className="text-xl font-bold text-[#16261E]">
            Quản Lý Kho Tri Thức AI &amp; Vector Embedding
          </h2>
          <p className="text-xs text-stone-600 mt-1">
            Chatbot kết hợp đồng thời dữ liệu bán hàng thời gian thực (giá, tồn kho lạnh, đơn hàng) và tìm kiếm ngữ nghĩa trên pgvector từ FAQ, Blog, Kỹ thuật canh tác &amp; Tài liệu Admin thêm mới.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncAndEmbed}
          disabled={isSyncing}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold shadow-sm transition-all disabled:opacity-60 cursor-pointer shrink-0"
        >
          <RefreshCw size={15} className={isSyncing ? "animate-spin" : ""} />
          {isSyncing ? "Đang đồng bộ & tạo Vector..." : "Đồng Bộ & Vector Hóa (pgvector)"}
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-[11px] font-semibold text-stone-500 uppercase">Trạng thái pgvector</div>
          <div className="mt-1.5 flex items-center gap-2 text-base font-bold text-emerald-700">
            <CheckCircle2 size={18} />
            {stats?.pgvectorEnabled ? "Đang hoạt động" : "Chưa bật"}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-[11px] font-semibold text-stone-500 uppercase">Tổng đoạn tri thức</div>
          <div className="mt-1.5 text-2xl font-black text-[#16261E]">
            {stats?.totalDocuments ?? 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-[11px] font-semibold text-stone-500 uppercase">Đã vector hóa (768d)</div>
          <div className="mt-1.5 text-2xl font-black text-emerald-700">
            {stats?.embeddedDocuments ?? 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-[11px] font-semibold text-stone-500 uppercase">Chờ tạo vector</div>
          <div className="mt-1.5 text-2xl font-black text-amber-600">
            {stats?.pendingDocuments ?? 0}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Add new Admin FAQ / Knowledge doc */}
        <form
          onSubmit={handleAddDocument}
          className="bg-white rounded-3xl border border-stone-200 p-5 space-y-3.5 shadow-xs"
        >
          <h3 className="text-sm font-bold text-[#16261E] flex items-center gap-2">
            <Plus size={16} className="text-emerald-700" /> Bổ Sung Tri Thức / FAQ Mới Cho AI
          </h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-stone-600 block mb-1">
                Phân loại
              </label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs bg-white"
              >
                <option value="ADMIN_FAQ">FAQ / Chính sách mới (Admin)</option>
                <option value="KNOWLEDGE">Kiến thức / Mẹo hay</option>
                <option value="FARMING_TECH">Kỹ thuật trồng trọt</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-stone-600 block mb-1">
                Link tham chiếu (tùy chọn)
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="/faq"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-stone-600 block mb-1">
              Tiêu đề / Chủ đề câu hỏi
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Chính sách giao hàng hỏa tốc nội thành Hà Nội & TP.HCM"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-stone-600 block mb-1">
              Nội dung kiến thức chi tiết
            </label>
            <textarea
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Nhập đầy đủ quy định, hướng dẫn hoặc kiến thức để Gemini embedding lưu vào pgvector..."
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={isSavingDoc}
            className="w-full py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isSavingDoc ? "Đang lưu & Vector hóa..." : "Lưu & Cho AI Học Ngay"}
          </button>
        </form>

        {/* Test Semantic Retrieval */}
        <div className="bg-white rounded-3xl border border-stone-200 p-5 space-y-3.5 shadow-xs">
          <h3 className="text-sm font-bold text-[#16261E] flex items-center gap-2">
            <Sparkles size={16} className="text-amber-600" /> Thử Truy Xuất Ngữ Nghĩa (Semantic Search)
          </h3>
          <form onSubmit={handleTestSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder="VD: cách giữ rau xanh lâu không bị úng, hoặc tiêu chuẩn xuất EU..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold hover:bg-stone-800 cursor-pointer disabled:opacity-60"
            >
              {isSearching ? "Đang tìm..." : "Truy xuất"}
            </button>
          </form>

          {lastUsedVector !== null && (
            <div className="text-[11px] text-stone-500">
              Chế độ tìm:{" "}
              <span className="font-bold text-emerald-700">
                {lastUsedVector ? "pgvector Cosine + Từ khóa tiếng Việt (Hybrid)" : "Từ khóa tiếng Việt"}
              </span>
            </div>
          )}

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {searchMatches.length === 0 ? (
              <div className="text-xs text-stone-400 py-8 text-center">
                Nhập thử 1 câu hỏi bất kỳ để kiểm tra top đoạn tri thức pgvector trả về cho Chatbot.
              </div>
            ) : (
              searchMatches.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-2xl border border-stone-200 bg-stone-50/70 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#16261E]">{m.title}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 shrink-0">
                      {Math.round(m.score * 100)}% {m.vectorMatched ? "Vector" : "Keyword"}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600 line-clamp-3">{m.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Document Table */}
      <div className="bg-white rounded-3xl border border-stone-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#16261E] flex items-center gap-2">
            <BookOpen size={16} className="text-emerald-700" /> Toàn Bộ Tài Liệu Đang Phục Vụ RAG ({docs.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-stone-50 text-[11px] font-bold uppercase text-stone-500 border-b border-stone-200">
                <th className="py-3 px-4">Nguồn</th>
                <th className="py-3 px-4">Tiêu đề &amp; Nội dung</th>
                <th className="py-3 px-4">Vector 768d</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-stone-400">
                    Đang tải dữ liệu pgvector...
                  </td>
                </tr>
              ) : (
                docs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-stone-50/70">
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-stone-100 text-stone-700 border border-stone-200">
                        {SOURCE_LABELS[doc.sourceType] ?? doc.sourceType}
                      </span>
                    </td>
                    <td className="py-3 px-4 align-top max-w-xl">
                      <div className="font-bold text-[#16261E]">{doc.title}</div>
                      <p className="text-[11px] text-stone-600 mt-0.5 line-clamp-2">{doc.content}</p>
                    </td>
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      {doc.embedded ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          Đã nhúng Vector
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          Chờ nhúng
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top text-right">
                      {doc.sourceType === "ADMIN_FAQ" ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteDoc(doc.id)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Xóa tài liệu"
                        >
                          <Trash2 size={14} />
                        </button>
                      ) : (
                        <span className="text-[11px] text-stone-400">Tự động</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
