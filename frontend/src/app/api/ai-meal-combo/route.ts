import { NextRequest, NextResponse } from "next/server";
import { callGeminiMultimodal, resolveGeminiApiKey } from "@/lib/ai-server";
import { resolveStorefrontProductPrice, type CampaignItem } from "@/lib/campaign-pricing";

type LiveProduct = {
  id: string;
  name: string;
  price: number;
  oldPrice?: number;
  unit: string;
  origin?: string;
  farm?: string;
  cert?: string;
  image?: string;
  categoryCode?: string;
  stockLeft: number;
  stockSource?: "WAREHOUSE" | "FARM" | null;
  batchCode?: string;
  active?: boolean;
};

type SelectedComboItem = {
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

const GOAL_CONFIG: Record<
  string,
  { title: string; keywords: string[]; dishes: string[]; tip: string }
> = {
  eat_clean: {
    title: "Thực đơn Eat Clean & Salad Tươi 3 Ngày",
    keywords: ["kale", "xoan", "xa lach", "ca chua", "bo", "dau", "cam", "dua"],
    dishes: [
      "Salad Xà lách Lô Lô & Cà chua bi sốt chanh leo",
      "Sinh tố Cải Xoăn Kale + Bơ sáp bổ sung chất xơ",
      "Tráng miệng Dâu tây / Cam sành tươi giàu Vitamin C",
    ],
    tip: "Ưu tiên rau thủy canh bảo quản 2°C - 5°C, rửa nhẹ với nước mát và dùng ngon nhất trong 3 ngày.",
  },
  family_meal: {
    title: "Combo Bữa Cơm Rau Củ Gia Đình",
    keywords: ["cai", "rau", "ca chua", "ca rot", "khoai", "bi", "muong", "ngot"],
    dishes: [
      "Canh rau củ ngọt thanh theo mùa",
      "Cải xanh / rau ăn lá xào tỏi giòn",
      "Trái cây tráng miệng sau bữa tối",
    ],
    tip: "Kết hợp rau ăn lá + củ quả chuẩn VietGAP giúp cân bằng dinh dưỡng cho cả nhà.",
  },
  fruit_boost: {
    title: "Combo Trái Cây Tươi Tăng Đề Kháng",
    keywords: ["dau", "cam", "bo", "xoai", "oi", "buoi", "trai"],
    dishes: [
      "Nước ép Cam sành tươi nguyên chất buổi sáng",
      "Sinh tố Bơ sáp béo mịn ít đường",
      "Trái cây tươi cắt sẵn bảo quản hộp mát",
    ],
    tip: "Cam sành & Dâu tây chứa nhiều Vitamin C tự nhiên; giữ nguyên hộp vi lỗ thoáng khí ở ngăn mát 4°C.",
  },
  hotpot: {
    title: "Combo Lẩu Rau Nấm & Tráng Miệng Cuối Tuần",
    keywords: ["xa lach", "cai", "nam", "ngo", "ca chua", "cam", "dau"],
    dishes: [
      "Nước dùng cà chua chín mọng tự nhiên",
      "Đĩa rau nhúng lẩu tươi giòn thu hoạch sáng sớm",
      "Tráng miệng trái cây mát lạnh cân vị",
    ],
    tip: "Rau nhúng lẩu từ kho lạnh giữ trọn độ giòn, không bị úng cuống khi chần nhanh.",
  },
};

function normalizeVi(str: string): string {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

function resolveBackendApiBase(): string {
  const configured = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL;
  if (configured && configured.startsWith("http")) {
    return configured.replace(/\/$/, "");
  }
  return "http://localhost:8080/api/v1";
}

function buildSmartCombo(
  products: LiveProduct[],
  goal: string,
  budget: number,
  servings: number,
  note: string
): {
  summary: string;
  dishes: string[];
  nutritionNote: string;
  items: SelectedComboItem[];
  totalPrice: number;
} {
  const cfg = GOAL_CONFIG[goal] || GOAL_CONFIG.eat_clean;
  const noteNorm = normalizeVi(note);
  const noteTokens = noteNorm.split(/[\s,;]+/).filter((t) => t.length >= 2);

  const ranked = [...products]
    .filter((p) => p.active !== false && (p.stockLeft ?? 0) > 0 && p.price > 0)
    .map((p) => {
      const hay = normalizeVi(`${p.name} ${p.categoryCode || ""} ${p.origin || ""}`);
      let score = 0;
      cfg.keywords.forEach((kw, idx) => {
        if (hay.includes(kw)) score += 12 - Math.min(idx, 8);
      });
      noteTokens.forEach((t) => {
        if (hay.includes(t)) score += 18;
      });
      if ((p.oldPrice || 0) > p.price) score += 3;
      if (p.stockSource === "WAREHOUSE") score += 2;
      return { product: p, score };
    })
    .sort((a, b) => b.score - a.score || a.product.price - b.product.price);

  const chosen: SelectedComboItem[] = [];
  let running = 0;
  const maxItems = servings >= 4 ? 5 : 4;

  for (const { product } of ranked) {
    if (chosen.length >= maxItems) break;
    if (running + product.price > budget && chosen.length >= 1) continue;

    const maxQtyAllowed = Math.min(servings >= 4 ? 2 : 1, Math.max(1, product.stockLeft));
    let qty = 1;
    if (maxQtyAllowed > 1 && running + product.price * 2 <= budget) {
      qty = 2;
    }

    running += product.price * qty;
    chosen.push({
      id: product.id,
      name: product.name,
      price: product.price,
      unit: product.unit || "Phần",
      qty,
      farm: product.farm || product.origin || "Nông Trại Liên Kết",
      cert: product.cert || "VietGAP",
      image: product.image || "/images/products/xa-lach.jpg",
      batchCode: product.batchCode,
      stockLeft: product.stockLeft,
      reason: product.stockSource === "WAREHOUSE" ? "Sẵn tại kho lạnh, xuất nhanh" : "Thu hoạch tươi tại vườn",
    });
  }

  if (chosen.length === 0 && ranked.length > 0) {
    const first = ranked[0].product;
    running = first.price;
    chosen.push({
      id: first.id,
      name: first.name,
      price: first.price,
      unit: first.unit || "Phần",
      qty: 1,
      farm: first.farm || first.origin || "Nông Trại Liên Kết",
      cert: first.cert || "VietGAP",
      image: first.image || "/images/products/xa-lach.jpg",
      batchCode: first.batchCode,
      stockLeft: first.stockLeft,
      reason: "Sản phẩm tươi tiêu biểu đang còn hàng",
    });
  }

  return {
    summary: `${cfg.title} (${servings} người · ngân sách ${budget.toLocaleString("vi-VN")} đ)`,
    dishes: cfg.dishes,
    nutritionNote: cfg.tip,
    items: chosen,
    totalPrice: running,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const goal = typeof body.goal === "string" ? body.goal : "eat_clean";
    const budget = Math.max(50000, Number(body.budget) || 250000);
    const servings = Math.min(10, Math.max(1, Number(body.servings) || 2));
    const dietaryNote = typeof body.dietaryNote === "string" ? body.dietaryNote.slice(0, 200) : "";

    const apiBase = resolveBackendApiBase();
    let rawProducts: LiveProduct[] = [];
    let campaigns: CampaignItem[] = [];
    try {
      const [prodRes, campRes] = await Promise.all([
        fetch(`${apiBase}/products`, { cache: "no-store" }),
        fetch(`${apiBase}/campaigns`, { cache: "no-store" }),
      ]);
      if (prodRes.ok) {
        const json = await prodRes.json();
        rawProducts = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
      }
      if (campRes.ok) {
        const cJson = await campRes.json();
        campaigns = Array.isArray(cJson) ? cJson : Array.isArray(cJson?.data) ? cJson.data : [];
      }
    } catch {
      rawProducts = [];
    }

    const products: LiveProduct[] = rawProducts.map((p) => {
      const priced = resolveStorefrontProductPrice(campaigns, p);
      return {
        ...p,
        price: priced.currentPrice,
        oldPrice: priced.discountPercent > 0 ? priced.basePrice : undefined,
      };
    });

    const inStock = products.filter((p) => p.active !== false && (p.stockLeft ?? 0) > 0 && p.price > 0);
    if (inStock.length === 0) {
      return NextResponse.json(
        {
          error: "Không lấy được danh sách nông sản còn hàng từ máy chủ backend.",
        },
        { status: 503 }
      );
    }

    const fallbackPlan = buildSmartCombo(inStock, goal, budget, servings, dietaryNote);

    const apiKey = resolveGeminiApiKey();
    if (!apiKey) {
      return NextResponse.json({
        ...fallbackPlan,
        source: "smart-inventory-planner",
      });
    }

    try {
      const compactCatalog = inStock.slice(0, 24).map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        unit: p.unit,
        stockLeft: p.stockLeft,
        cert: p.cert,
      }));

      const prompt = `Bạn là chuyên gia dinh dưỡng AgriTrace. Hãy lập 1 combo thực đơn từ ĐÚNG danh sách sản phẩm còn hàng bên dưới.
Yêu cầu khách: mục tiêu="${goal}", số người=${servings}, ngân sách tối đa=${budget} VND, ghi chú="${dietaryNote || "không có"}".
Danh sách sản phẩm thật: ${JSON.stringify(compactCatalog)}

Trả về DUY NHẤT JSON hợp lệ (không markdown) theo cấu trúc:
{"summary":"...","dishes":["Món 1","Món 2","Món 3"],"nutritionNote":"...","selected":[{"id":"<exact id>","qty":1,"reason":"<lý do ngắn>"}]}`;

      const geminiResult = await callGeminiMultimodal({
        apiKey,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        temperature: 0.3,
        maxOutputTokens: 700,
        responseMimeType: "application/json",
        timeoutMs: 9000,
      });

      if (geminiResult?.text) {
        const cleaned = geminiResult.text.replace(/```json|```/g, "").trim();
        const parsed = JSON.parse(cleaned) as {
          summary?: string;
          dishes?: string[];
          nutritionNote?: string;
          selected?: Array<{ id?: string; qty?: number; reason?: string }>;
        };

        const byId = new Map(inStock.map((p) => [String(p.id), p]));
        const validated: SelectedComboItem[] = [];
        let total = 0;

        for (const s of parsed.selected || []) {
          const prod = byId.get(String(s.id || ""));
          if (!prod) continue;
          const qty = Math.min(Math.max(1, Number(s.qty) || 1), Math.max(1, prod.stockLeft));
          if (total + prod.price * qty > budget * 1.15 && validated.length >= 2) continue;
          total += prod.price * qty;
          validated.push({
            id: prod.id,
            name: prod.name,
            price: prod.price,
            unit: prod.unit || "Phần",
            qty,
            farm: prod.farm || prod.origin || "Nông Trại Liên Kết",
            cert: prod.cert || "VietGAP",
            image: prod.image || "/images/products/xa-lach.jpg",
            batchCode: prod.batchCode,
            stockLeft: prod.stockLeft,
            reason: s.reason || "Phù hợp thực đơn gợi ý",
          });
        }

        if (validated.length > 0) {
          return NextResponse.json({
            summary: parsed.summary || fallbackPlan.summary,
            dishes: Array.isArray(parsed.dishes) && parsed.dishes.length > 0 ? parsed.dishes : fallbackPlan.dishes,
            nutritionNote: parsed.nutritionNote || fallbackPlan.nutritionNote,
            items: validated,
            totalPrice: total,
            source: geminiResult.model,
          });
        }
      }
    } catch {
      // Fallback cleanly to deterministic inventory planner
    }

    return NextResponse.json({
      ...fallbackPlan,
      source: "smart-inventory-planner",
    });
  } catch (err) {
    console.error("AI meal combo error:", err);
    return NextResponse.json({ error: "Không thể tạo gợi ý thực đơn lúc này." }, { status: 500 });
  }
}
