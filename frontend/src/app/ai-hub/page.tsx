"use client";

import { useEffect, useState } from "react";
import {
  Bot,
  ChefHat,
  CheckCircle2,
  Leaf,
  PackageCheck,
  ShoppingBag,
  Sparkles,
  Utensils,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { GeminiChatWidget } from "@/components/ai-chat/gemini-chat-widget";
import { catalogService, type ApiProduct } from "@/services/catalog.service";
import { useCartStore } from "@/stores/cart-store";
import { toast } from "@/stores/toast-store";

type ComboItem = {
  id: string;
  name: string;
  price: number;
  unit: string;
  qty: number;
  farm: string;
  cert: string;
  image: string;
  batchCode?: string;
  stockLeft: number;
  reason: string;
};

type MealComboPlan = {
  summary: string;
  dishes: string[];
  nutritionNote: string;
  items: ComboItem[];
  totalPrice: number;
  source?: string;
};

export default function AiHubPage() {
  const { addItem } = useCartStore();
  const [activeTab, setActiveTab] = useState<"combo" | "chatbot" | "inventory">("combo");

  // Meal Combo state
  const [goal, setGoal] = useState<"eat_clean" | "family_meal" | "fruit_boost" | "hotpot">("eat_clean");
  const [budget, setBudget] = useState<number>(250000);
  const [servings, setServings] = useState<number>(2);
  const [dietaryNote, setDietaryNote] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [plan, setPlan] = useState<MealComboPlan | null>(null);
  const [comboAdded, setComboAdded] = useState(false);

  // Live catalog availability overview (real DB inventory, zero hardcoded arrays)
  const [liveProducts, setLiveProducts] = useState<ApiProduct[]>([]);
  const [loadingLive, setLoadingLive] = useState(false);

  useEffect(() => {
    setLoadingLive(true);
    catalogService
      .getProducts()
      .then((list) => setLiveProducts(list || []))
      .catch(() => setLiveProducts([]))
      .finally(() => setLoadingLive(false));
  }, []);

  async function handleGenerateCombo(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setIsGenerating(true);
    setComboAdded(false);
    try {
      const res = await fetch("/api/ai-meal-combo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal, budget, servings, dietaryNote }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không tạo được gợi ý thực đơn.");
        return;
      }
      setPlan(data);
    } catch {
      toast.error("Lỗi kết nối tới trợ lý AI thực đơn.");
    } finally {
      setIsGenerating(false);
    }
  }

  function handleAddComboToCart() {
    if (!plan || plan.items.length === 0) return;
    for (const it of plan.items) {
      addItem(
        {
          id: it.id,
          name: it.name,
          price: it.price,
          unit: it.unit,
          farm: it.farm,
          cert: it.cert,
          image: it.image,
          batchCode: it.batchCode,
        },
        it.qty
      );
    }
    setComboAdded(true);
    toast.success(`Đã thêm toàn bộ ${plan.items.length} nông sản trong combo vào giỏ hàng!`);
  }

  const activeInventory = liveProducts.filter((p) => p.active !== false);

  return (
    <div className="bg-[#FBF9F5] text-[#16261E] min-h-screen py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Page Header */}
        <div className="bg-gradient-to-r from-[#16261E] via-[#1B3326] to-[#16261E] text-white p-6 sm:p-8 rounded-3xl flex flex-wrap items-center justify-between gap-4 shadow-xl border border-[#243B2E]">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-300/30 flex items-center justify-center text-amber-300 shadow-lg">
              <Sparkles size={26} />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-serif text-xl sm:text-2xl font-bold tracking-tight">
                  Trung Tâm Trợ Lý Thông Minh AgriTrace
                </h1>
                <span className="text-[11px] font-mono bg-amber-400/15 text-amber-300 font-bold px-2.5 py-0.5 rounded-full border border-amber-300/30">
                  Live Inventory AI
                </span>
              </div>
              <p className="text-xs sm:text-sm text-emerald-100/80 mt-1">
                Lên thực đơn gợi ý combo nông sản từ tồn kho thực tế, hỏi đáp FAQ & kiểm tra độ sẵn hàng theo thời gian thực.
              </p>
            </div>
          </div>
        </div>

        {/* 3 AI Pillars Tab Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("combo")}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              activeTab === "combo"
                ? "bg-white border-[#166534] shadow-md ring-2 ring-emerald-700/15"
                : "bg-[#F6F3EC] border-[#E4DFD5] hover:bg-white text-stone-600"
            }`}
          >
            <div className="flex items-center gap-2 text-[#166534] font-bold text-sm mb-1">
              <ChefHat size={18} />
              <span>AI 1: Gợi Ý Thực Đơn & Combo</span>
            </div>
            <p className="text-xs text-stone-500">Chọn mục tiêu &amp; ngân sách → ghép combo từ kho thật, 1 click bỏ giỏ</p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("chatbot")}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              activeTab === "chatbot"
                ? "bg-white border-[#166534] shadow-md ring-2 ring-emerald-700/15"
                : "bg-[#F6F3EC] border-[#E4DFD5] hover:bg-white text-stone-600"
            }`}
          >
            <div className="flex items-center gap-2 text-[#16261E] font-bold text-sm mb-1">
              <Bot size={18} className="text-emerald-700" />
              <span>AI 2: Trợ Lý FAQ & Tra Lô QR</span>
            </div>
            <p className="text-xs text-stone-500">Giải đáp chính sách, đổi trả, VietGAP, bảo quản & hướng dẫn</p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("inventory")}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              activeTab === "inventory"
                ? "bg-white border-[#166534] shadow-md ring-2 ring-emerald-700/15"
                : "bg-[#F6F3EC] border-[#E4DFD5] hover:bg-white text-stone-600"
            }`}
          >
            <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm mb-1">
              <PackageCheck size={18} className="text-emerald-700" />
              <span>AI 3: Nguồn Hàng Kho Lạnh & Vườn</span>
            </div>
            <p className="text-xs text-stone-500">Theo dõi sản lượng đang còn hàng thật theo Kho lạnh / Tại vườn</p>
          </button>
        </div>

        {/* TAB 1: MEAL COMBO PLANNER */}
        {activeTab === "combo" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleGenerateCombo} className="lg:col-span-5 bento-card p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="font-serif font-bold text-lg text-[#16261E] flex items-center gap-2">
                  <Utensils size={18} className="text-[#166534]" />
                  <span>Thiết lập nhu cầu bữa ăn</span>
                </h2>
                <p className="text-xs text-stone-500">
                  AI chỉ chọn các nông sản đang còn hàng thật trong cơ sở dữ liệu để đảm bảo đặt được ngay.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-stone-700 block">1. Mục tiêu thực đơn</label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {[
                    { key: "eat_clean", label: "Eat Clean / Salad" },
                    { key: "family_meal", label: "Cơm nhà đủ món" },
                    { key: "fruit_boost", label: "Trái cây & Vitamin" },
                    { key: "hotpot", label: "Lẩu rau cuối tuần" },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setGoal(opt.key as typeof goal)}
                      className={`p-2.5 rounded-xl border text-left font-semibold transition-all cursor-pointer ${
                        goal === opt.key
                          ? "bg-emerald-50 border-emerald-700 text-emerald-950"
                          : "bg-stone-50 border-stone-200 text-stone-600 hover:bg-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="space-y-1.5">
                  <label className="font-bold text-stone-700 block">2. Ngân sách tối đa</label>
                  <select
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-stone-200 bg-white font-semibold"
                  >
                    <option value={150000}>Khoảng 150.000 đ</option>
                    <option value={250000}>Khoảng 250.000 đ</option>
                    <option value={400000}>Khoảng 400.000 đ</option>
                    <option value={600000}>Khoảng 600.000 đ</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-stone-700 block">3. Khẩu phần</label>
                  <select
                    value={servings}
                    onChange={(e) => setServings(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-stone-200 bg-white font-semibold"
                  >
                    <option value={1}>1 người</option>
                    <option value={2}>2 người</option>
                    <option value={4}>Gia đình 4 người</option>
                    <option value={6}>Tiệc 6+ người</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <label className="font-bold text-stone-700 block">4. Ghi chú ưu tiên nguyên liệu (tùy chọn)</label>
                <input
                  type="text"
                  value={dietaryNote}
                  onChange={(e) => setDietaryNote(e.target.value)}
                  placeholder="Ví dụ: ưu tiên dâu tây, cải kale, cam sành..."
                  className="w-full h-10 px-3 rounded-xl border border-stone-200 bg-white outline-none focus:border-emerald-700"
                />
              </div>

              <button
                type="submit"
                disabled={isGenerating}
                className="w-full py-3 rounded-xl bg-[#166534] hover:bg-[#14532D] disabled:bg-stone-300 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {isGenerating ? "Đang phân tích tồn kho thật..." : "Gợi Ý Combo Từ Tồn Kho Thật"}
              </button>
            </form>

            <div className="lg:col-span-7 bento-card p-5 sm:p-6 space-y-5">
              {!plan ? (
                <div className="py-12 text-center space-y-3 text-xs text-stone-500">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                    <Leaf size={24} />
                  </div>
                  <p className="font-bold text-sm text-[#16261E]">Chọn mục tiêu bên trái để tạo combo nông sản tươi</p>
                  <p className="max-w-md mx-auto">
                    Hệ thống sẽ kết nối kho dữ liệu sản phẩm thật, chọn các món còn tồn kho khớp ngân sách và cho phép bạn thêm toàn bộ combo vào giỏ chỉ với 1 nút bấm.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-stone-200">
                    <div>
                      <h3 className="font-serif font-bold text-base text-[#16261E]">{plan.summary}</h3>
                      <p className="text-xs text-stone-500 mt-0.5">{plan.nutritionNote}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px] font-bold">
                      {plan.source || "live-stock"}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#F6F3EC] border border-[#E4DFD5] space-y-1.5 text-xs">
                    <div className="font-bold text-[#16261E]">Thực đơn gợi ý chế biến:</div>
                    <ul className="list-disc pl-4 space-y-1 text-stone-700">
                      {plan.dishes.map((dish, idx) => (
                        <li key={idx}>{dish}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-[#16261E]">
                      Nguyên liệu còn hàng khớp ngân sách ({plan.items.length} món):
                    </div>
                    {plan.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-stone-200 bg-white"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-stone-100 shrink-0">
                            <Image
                              src={item.image || "/images/products/xa-lach.jpg"}
                              alt={item.name}
                              fill
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-stone-900 truncate">{item.name}</div>
                            <div className="text-[11px] text-stone-500 truncate">
                              {item.farm} · Còn {item.stockLeft} {item.unit} · {item.reason}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-xs text-emerald-800">
                            {(item.price * item.qty).toLocaleString("vi-VN")} đ
                          </div>
                          <div className="text-[10px] text-stone-500">
                            {item.qty} × {item.unit}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-stone-500">Tổng dự kiến combo</div>
                      <div className="font-mono font-black text-lg text-[#166534]">
                        {plan.totalPrice.toLocaleString("vi-VN")} đ
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddComboToCart}
                        className="px-4 py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        {comboAdded ? <CheckCircle2 size={14} /> : <ShoppingBag size={14} />}
                        <span>{comboAdded ? "Đã thêm vào giỏ" : "Thêm cả Combo vào Giỏ"}</span>
                      </button>
                      {comboAdded && (
                        <Link
                          href="/cart"
                          className="px-4 py-2.5 rounded-xl border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-xs font-bold"
                        >
                          Tới Giỏ Hàng →
                        </Link>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: AI CHATBOT (GEMINI) */}
        {activeTab === "chatbot" && (
          <div className="space-y-4">
            <GeminiChatWidget minHeight="620px" />
          </div>
        )}

        {/* TAB 3: LIVE CATALOG & COLD CHAIN AVAILABILITY */}
        {activeTab === "inventory" && (
          <div className="bento-card p-6 space-y-4">
            <div className="border-b border-[#F0ECE1] pb-3 flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="font-serif font-bold text-base text-[#16261E]">
                  Trạng Thái Nguồn Hàng Thực Tế Theo Thời Gian Thực
                </h3>
                <p className="text-xs text-stone-500">
                  Dữ liệu đồng bộ trực tiếp từ API Kho lạnh & Nông trại (không dùng dữ liệu tĩnh).
                </p>
              </div>
              <Link href="/products" className="text-xs font-bold text-emerald-800 hover:underline">
                Mở Cửa Hàng →
              </Link>
            </div>

            {loadingLive ? (
              <div className="py-8 text-center text-xs text-stone-500">Đang tải dữ liệu tồn kho thực...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E4DFD5] text-stone-500 uppercase text-[11px] font-mono font-bold">
                      <th className="py-2.5 px-3">Nông sản</th>
                      <th className="py-2.5 px-3">Nhà vườn</th>
                      <th className="py-2.5 px-3">Nguồn cấp</th>
                      <th className="py-2.5 px-3">Tồn khả dụng</th>
                      <th className="py-2.5 px-3">Giá bán</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE1]">
                    {activeInventory.map((p) => (
                      <tr key={p.id} className="hover:bg-[#FBF9F5]">
                        <td className="py-3 px-3 font-bold text-[#16261E]">{p.name}</td>
                        <td className="py-3 px-3 text-stone-600">{p.farm || p.origin}</td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              p.stockLeft <= 0
                                ? "bg-rose-50 text-rose-700"
                                : p.stockSource === "FARM"
                                ? "bg-amber-50 text-amber-800"
                                : "bg-emerald-50 text-emerald-800"
                            }`}
                          >
                            {p.stockLeft <= 0
                              ? "HẾT HÀNG"
                              : p.stockSource === "FARM"
                              ? "TẠI VƯỜN"
                              : "KHO LẠNH"}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          {p.stockLeft} {p.unit}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-[#166534]">
                          {p.price.toLocaleString("vi-VN")} đ
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
