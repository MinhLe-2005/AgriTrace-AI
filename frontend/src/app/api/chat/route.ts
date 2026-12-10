import { NextRequest, NextResponse } from "next/server";
import {
  callGeminiMultimodal,
  parseDataUrlImage,
  resolveBackendApiBase,
  resolveGeminiApiKey,
  type GeminiContent,
  type GeminiPart,
} from "@/lib/ai-server";

interface CatalogEntry {
  id: string;
  name: string;
  basePrice: number;
  currentPrice: number;
  unit: string;
  batchCode: string;
  origin: string;
  cert: string;
  pesticide: string;
  coldChain: string;
  stockLeft: number;
  stockSource?: string | null;
  categoryCode?: string;
}

interface VoucherEntry {
  code: string;
  title: string;
  discount: string;
  minOrder: string;
  exp: string;
}

interface CustomerOrderEntry {
  orderCode: string;
  status: string;
  total: number;
  createdAt?: string;
  receiverName?: string;
  receiverAddress?: string;
  driverName?: string;
  driverPhone?: string;
  shipmentCode?: string;
  itemsSummary: string;
}

interface CustomerLoyaltyEntry {
  tier: string;
  currentPoints: number;
  lifetimePoints: number;
  totalSpent: number;
  nextTier: string;
  nextTierThreshold: number;
  pointsMultiplier: number;
}

interface LiveStoreContext {
  products: CatalogEntry[];
  vouchers: VoucherEntry[];
  orders: CustomerOrderEntry[];
  loyalty: CustomerLoyaltyEntry | null;
  matchedTrace: Record<string, unknown> | null;
  matchedJourney: Record<string, unknown> | null;
  isAuthenticated: boolean;
  userName?: string;
  fromLiveBackend: boolean;
}

// Fallback only when the Spring Boot backend is temporarily unreachable
const FALLBACK_CATALOG: CatalogEntry[] = [
  {
    id: "fallback-dt",
    name: "Dâu Tây New Zealand Mộc Châu",
    basePrice: 210000,
    currentPrice: 170100,
    unit: "Hộp 500g",
    batchCode: "LOT-DT-2026-11",
    origin: "HTX Nông Sản Sạch Mộc Châu (Sơn La)",
    cert: "GlobalGAP / VietGAP",
    pesticide: "Kiểm định NIFC tồn dư BVTV = 0",
    coldChain: "Bảo quản xe lạnh 2°C – 5°C",
    stockLeft: 25,
    categoryCode: "trai_cay",
  },
  {
    id: "fallback-cs",
    name: "Cam Sành Hàm Yên Tép Vàng Mọng Nước",
    basePrice: 55000,
    currentPrice: 45000,
    unit: "KG",
    batchCode: "SP-CS-03",
    origin: "HTX Cam Sành Hàm Yên (Tuyên Quang)",
    cert: "VietGAP",
    pesticide: "BVTV = 0, đạt chuẩn an toàn sinh học",
    coldChain: "Kho mát 2°C – 5°C",
    stockLeft: 40,
    categoryCode: "trai_cay",
  },
  {
    id: "fallback-xl",
    name: "Xà Lách Lô Lô Xanh Thủy Canh",
    basePrice: 42000,
    currentPrice: 33600,
    unit: "KG",
    batchCode: "LOT-XL-2026-08",
    origin: "Nông Trại Xanh Thủy Canh Đà Lạt (Lâm Đồng)",
    cert: "GlobalGAP / VietGAP",
    pesticide: "Quatest 1 BVTV = 0",
    coldChain: "Thu hoạch 05:30 sáng, xe lạnh 2°C – 5°C",
    stockLeft: 30,
    categoryCode: "rau_la",
  },
  {
    id: "fallback-kl",
    name: "Cải Xoăn Kale Hữu Cơ Dinh Dưỡng",
    basePrice: 75000,
    currentPrice: 60000,
    unit: "KG",
    batchCode: "SP-KL-05",
    origin: "Nông Trại Xanh Thủy Canh Đà Lạt (Lâm Đồng)",
    cert: "Organic BioCert",
    pesticide: "100% hữu cơ, không hóa chất",
    coldChain: "Bảo quản mát 2°C – 5°C",
    stockLeft: 20,
    categoryCode: "rau_la",
  },
];

const FAQ_KNOWLEDGE_PROMPT = `
KHO TRI THỨC FAQ & CHÍNH SÁCH AGRITRACE:
1. CHUỖI LẠNH & GIAO HÀNG (/faq, /about):
   - Xe lạnh chuyên dụng AgriCold-Chain duy trì 2°C – 5°C với cảm biến IoT thời gian thực.
   - Phí ship xe lạnh đồng giá 25.000 đ/đơn; MIỄN PHÍ VẬN CHUYỂN (Freeship) đơn từ 150.000 đ trở lên hoặc khi dùng mã FREESHIP.
   - Thu hoạch từ 05:30 sáng, giao nhanh nội thành 2 giờ theo 3 khung giờ: Sáng (08:00–11:00), Chiều (14:00–17:00), Tối (18:00–21:00).

2. ĐỔI TRẢ 1-ĐỔI-1 (24H) & HOÀN TIỀN 2 GIỜ (/faq):
   - Đổi trả miễn phí hoặc hoàn tiền 100% trong 24 giờ kể từ lúc nhận hàng nếu dập nát, hư hỏng, sai loại hoặc lỗi chuỗi lạnh (không phải gửi trả hàng hỏng).
   - Quy trình: Chụp ảnh mở thùng -> vào Đơn Mua chọn "Khiếu nại / Hoàn tiền" hoặc bấm "Hỗ trợ tổng đài" -> hoàn tiền VietQR trong 2 giờ hoặc giao bù. Có AI Vision hỗ trợ soi ảnh thực tế ngay trong khung khiếu nại và chat.

3. TRUY XUẤT NGUỒN GỐC MÃ QR GS1 & VIETGAP (/traceability):
   - Quét QR hoặc nhập mã lô trên /traceability để xem: Nhà vườn & VietGAP/GlobalGAP, Nhật ký canh tác điện tử, Phiếu kiểm định BVTV = 0 (NIFC/Quatest) và Biểu đồ nhiệt độ kho lạnh FEFO + xe lạnh IoT.

4. THANH TOÁN PAYOS VIETQR & COD (/cart):
   - PayOS VietQR 24/7 (Webhook tự động ~2 giây, giữ hàng kho lạnh tối đa 30 phút).
   - COD đồng kiểm chất lượng trước khi trả tiền mặt.

5. HỘI VIÊN AGRICLUB, TÍCH ĐIỂM & VOUCHER (/loyalty):
   - Tích điểm: Mỗi 10.000 đ chi tiêu thành công = 1 điểm cơ bản × hệ số hạng (x1.0 đến x2.0) + thưởng +20 điểm khi đồng kiểm & đánh giá đơn hàng (1 lần/đơn).
   - 4 hạng tiếng Anh chuẩn hệ thống: BRONZE (0đ, x1.0), SILVER (từ 1.000.000đ, x1.2), GOLD (từ 3.000.000đ, x1.5), DIAMOND (từ 7.000.000đ, x2.0).

6. ĐỐI TÁC & LIÊN HỆ (/contact):
   - Hotline (07:00 – 21:00): 1900 888 666 | Email: lequangminhqwer@gmail.com | Chat Tổng đài trực tuyến & chat trực tiếp Tài xế/Giao nhận trong Đơn Mua.
`;

async function safeFetchJson(url: string, headers: Record<string, string> = {}, timeoutMs = 5000): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchLiveStoreContext(options: {
  authToken?: string;
  userEmail?: string;
  userName?: string;
  lastUserMessage: string;
}): Promise<LiveStoreContext> {
  const apiBase = resolveBackendApiBase();
  const authHeaders: Record<string, string> = options.authToken
    ? { Authorization: `Bearer ${options.authToken}` }
    : {};
  const isAuthenticated = Boolean(options.authToken);

  const batchMatch = options.lastUserMessage.match(/\b(?:LOT|SP|LH)-[A-Z0-9-]{2,}\b/i);
  const orderMatch = options.lastUserMessage.match(/\bAGRI-[A-Z0-9-]{2,}\b/i);

  const [rawProducts, rawVouchers, rawOrders, rawLoyalty, rawTrace, rawJourney] = await Promise.all([
    safeFetchJson(`${apiBase}/products`),
    safeFetchJson(`${apiBase}/vouchers`),
    isAuthenticated
      ? safeFetchJson(
          `${apiBase}/orders${options.userEmail ? `?email=${encodeURIComponent(options.userEmail)}` : ""}`,
          authHeaders
        )
      : Promise.resolve(null),
    isAuthenticated
      ? safeFetchJson(
          `${apiBase}/loyalty/me${options.userEmail ? `?email=${encodeURIComponent(options.userEmail)}` : ""}`,
          authHeaders
        )
      : Promise.resolve(null),
    batchMatch
      ? safeFetchJson(`${apiBase}/traceability/${encodeURIComponent(batchMatch[0].toUpperCase())}`)
      : Promise.resolve(null),
    orderMatch && isAuthenticated
      ? safeFetchJson(`${apiBase}/orders/${encodeURIComponent(orderMatch[0].toUpperCase())}/journey`, authHeaders)
      : Promise.resolve(null),
  ]);

  let products: CatalogEntry[] = [];
  let fromLiveBackend = false;
  if (Array.isArray(rawProducts) && rawProducts.length > 0) {
    fromLiveBackend = true;
    products = rawProducts
      .filter((p) => p && p.active !== false)
      .map((p) => ({
        id: String(p.id ?? ""),
        name: String(p.name ?? "Nông sản"),
        basePrice: Number(p.oldPrice ?? p.price ?? 0),
        currentPrice: Number(p.price ?? 0),
        unit: String(p.unit ?? "KG"),
        batchCode: String(p.batchCode ?? ""),
        origin: String(p.farm || p.origin || "Trang trại đối tác AgriTrace"),
        cert: String(p.cert || "VietGAP"),
        pesticide: String(p.pesticide || "Kiểm định BVTV = 0"),
        coldChain: String(p.temperature || "Bảo quản lạnh 2°C – 5°C"),
        stockLeft: Number(p.stockLeft ?? 0),
        stockSource: p.stockSource ? String(p.stockSource) : null,
        categoryCode: p.categoryCode ? String(p.categoryCode) : undefined,
      }));
  } else {
    products = FALLBACK_CATALOG;
  }

  const vouchers: VoucherEntry[] = Array.isArray(rawVouchers)
    ? rawVouchers
        .filter((v) => v && v.active !== false && !v.ownerEmail)
        .slice(0, 8)
        .map((v) => ({
          code: String(v.code || ""),
          title: String(v.title || ""),
          discount: String(v.discount || ""),
          minOrder: String(v.minOrder || "0"),
          exp: String(v.exp || ""),
        }))
    : [];

  const orders: CustomerOrderEntry[] = Array.isArray(rawOrders)
    ? rawOrders.slice(0, 6).map((o) => ({
        orderCode: String(o.orderCode || ""),
        status: String(o.status || ""),
        total: Number(o.total || 0),
        createdAt: o.createdAt ? String(o.createdAt) : undefined,
        receiverName: o.receiverName ? String(o.receiverName) : undefined,
        receiverAddress: o.receiverAddress ? String(o.receiverAddress) : undefined,
        driverName: o.driverName ? String(o.driverName) : undefined,
        driverPhone: o.driverPhone ? String(o.driverPhone) : undefined,
        shipmentCode: o.shipmentCode ? String(o.shipmentCode) : undefined,
        itemsSummary: Array.isArray(o.items)
          ? o.items.map((it: { name?: string; qty?: string }) => `${it.name || ""} (${it.qty || "1"})`).join(", ")
          : "Nông sản VietGAP",
      }))
    : [];

  let loyalty: CustomerLoyaltyEntry | null = null;
  if (rawLoyalty && typeof rawLoyalty === "object") {
    const data = ((rawLoyalty as { data?: unknown }).data ?? rawLoyalty) as Record<string, unknown>;
    if (data && typeof data.currentPoints !== "undefined") {
      loyalty = {
        tier: String(data.tier || "BRONZE").toUpperCase(),
        currentPoints: Number(data.currentPoints || 0),
        lifetimePoints: Number(data.lifetimePoints || 0),
        totalSpent: Number(data.totalSpent || 0),
        nextTier: String(data.nextTier || "SILVER").toUpperCase(),
        nextTierThreshold: Number(data.nextTierThreshold || 1000000),
        pointsMultiplier: Number(data.pointsMultiplier || 1.0),
      };
    }
  }

  const matchedTrace =
    rawTrace && typeof rawTrace === "object" && !Array.isArray(rawTrace)
      ? (((rawTrace as { data?: Record<string, unknown> }).data ?? rawTrace) as Record<string, unknown>)
      : null;

  const matchedJourney =
    rawJourney && typeof rawJourney === "object" && !Array.isArray(rawJourney)
      ? (((rawJourney as { data?: Record<string, unknown> }).data ?? rawJourney) as Record<string, unknown>)
      : null;

  return {
    products,
    vouchers,
    orders,
    loyalty,
    matchedTrace,
    matchedJourney,
    isAuthenticated,
    userName: options.userName,
    fromLiveBackend,
  };
}

function orderStatusLabel(status: string): string {
  switch ((status || "").toUpperCase()) {
    case "PENDING_PAYMENT":
      return "Chờ thanh toán VietQR";
    case "PAID":
      return "Đã thanh toán — Chờ chuẩn bị kho";
    case "CONFIRMED":
      return "Đã xác nhận — Chờ đóng gói";
    case "PROCESSING":
      return "Đang đóng gói lạnh";
    case "SHIPPING":
      return "Đang vận chuyển xe lạnh";
    case "DELIVERED":
    case "COMPLETED":
      return "Đã giao thành công";
    case "CANCELLED":
      return "Đã hủy";
    case "REFUNDED":
      return "Đã hoàn tiền";
    default:
      return status;
  }
}

function productActionLine(p: CatalogEntry): string {
  const shortName = p.name.split(" ").slice(0, 4).join(" ");
  const query = encodeURIComponent(shortName);
  const code = encodeURIComponent(p.batchCode || p.id);
  return `[[ACTION: ⚡ Mua ${shortName} (${p.currentPrice.toLocaleString("vi-VN")}đ) | /products?search=${query}&buy=${code}]]`;
}

function buildSystemInstruction(ctx: LiveStoreContext): string {
  const inStockProducts = ctx.products.filter((p) => p.stockLeft > 0);
  const outOfStockProducts = ctx.products.filter((p) => p.stockLeft <= 0);

  const productListText =
    ctx.products.length > 0
      ? ctx.products
          .map(
            (p) =>
              `- ${p.name} | Giá bán: ${p.currentPrice.toLocaleString("vi-VN")} đ/${p.unit} (Gốc: ${p.basePrice.toLocaleString("vi-VN")} đ) | Tồn kho khả dụng: ${
                p.stockLeft > 0 ? `${p.stockLeft} ${p.unit} (${p.stockSource === "FARM" ? "tại vườn" : "kho lạnh"})` : "HẾT HÀNG TẠM THỜI"
              } | Mã lô: ${p.batchCode || p.id} | Nguồn: ${p.origin} | Chuẩn: ${p.cert}, ${p.pesticide} | Bảo quản: ${p.coldChain}`
          )
          .join("\n")
      : "(Chưa tải được danh mục sản phẩm)";

  const voucherText =
    ctx.vouchers.length > 0
      ? ctx.vouchers
          .map((v) => `- Mã \`${v.code}\`: ${v.title} (Giảm ${v.discount}, đơn tối thiểu ${v.minOrder} đ, HSD: ${v.exp})`)
          .join("\n")
      : "- FREESHIP (Freeship 25.000đ đơn từ 150.000đ), AGRI30 (giảm 30.000đ), VIPGOLD";

  let customerSection = "\nTRẠNG THÁI KHÁCH HÀNG HIỆN TẠI: Khách vãng lai (chưa đăng nhập).";
  if (ctx.isAuthenticated) {
    const ordersSummary =
      ctx.orders.length > 0
        ? ctx.orders
            .map(
              (o) =>
                `  + Đơn #${o.orderCode}: ${orderStatusLabel(o.status)} (${o.status}) · Tổng ${o.total.toLocaleString("vi-VN")} đ · Món: ${o.itemsSummary}${
                  o.driverName ? ` · Tài xế: ${o.driverName} (${o.driverPhone || ""})` : ""
                }${o.shipmentCode ? ` · Chuyến: ${o.shipmentCode}` : ""}`
            )
            .join("\n")
        : "  + Chưa có đơn hàng nào.";

    const loyaltySummary = ctx.loyalty
      ? `Hạng ${ctx.loyalty.tier} (${ctx.loyalty.pointsMultiplier}x điểm) · Điểm khả dụng: ${ctx.loyalty.currentPoints} điểm · Tổng chi tiêu: ${ctx.loyalty.totalSpent.toLocaleString(
          "vi-VN"
        )} đ${ctx.loyalty.nextTier !== "MAX" ? ` · Mục tiêu lên ${ctx.loyalty.nextTier}: ${ctx.loyalty.nextTierThreshold.toLocaleString("vi-VN")} đ` : ""}.`
      : "Chưa tải được hồ sơ điểm.";

    customerSection = `\nDỮ LIỆU THỰC TẾ CỦA KHÁCH ĐANG ĐĂNG NHẬP (${ctx.userName || "Khách hàng"}):
- Hội viên AgriClub: ${loyaltySummary}
- Đơn hàng gần đây:\n${ordersSummary}`;
  }

  let lookupSection = "";
  if (ctx.matchedTrace) {
    lookupSection += `\nTHÔNG TIN TRUY XUẤT LÔ HÀNG ĐƯỢC NHẮC:\n${JSON.stringify(ctx.matchedTrace).slice(0, 1200)}`;
  }
  if (ctx.matchedJourney) {
    lookupSection += `\nHÀNH TRÌNH CHI TIẾT ĐƠN HÀNG ĐƯỢC NHẮC:\n${JSON.stringify(ctx.matchedJourney).slice(0, 1200)}`;
  }

  return `Bạn là Trợ lý AI Thông Minh của Hệ Thống Nông Sản Sạch AgriTrace AI.
QUAN TRỌNG: Dữ liệu sản phẩm, tồn kho, voucher, đơn hàng và điểm hội viên bên dưới là DỮ LIỆU THẬT từ hệ thống tại thời điểm hiện tại (${
    ctx.fromLiveBackend ? "kết nối Live DB" : "dữ liệu dự phòng"
  }).
- Chỉ báo CÒN HÀNG cho sản phẩm có Tồn kho > 0 (${inStockProducts.length} món còn hàng, ${outOfStockProducts.length} món tạm hết).
- Nếu khách gửi kèm ảnh nông sản, hãy quan sát kỹ màu sắc, độ tươi, vết dập/héo/mốc trên ảnh để tư vấn trung thực độ tươi hoặc hướng dẫn khiếu nại 1-đổi-1 trong 24H nếu hàng bị hỏng.

DANH MỤC NÔNG SẢN & TỒN KHO HIỆN TẠI:
${productListText}

VOUCHER ĐANG MỞ HIỆN TẠI:
${voucherText}
${customerSection}
${lookupSection}

${FAQ_KNOWLEDGE_PROMPT}

QUY TẮC NÚT HÀNH ĐỘNG (INTERACTIVE ACTION BUTTONS):
Cuối câu trả lời, luôn gắn 1-3 nút điều hướng phù hợp nhất đúng cú pháp:
[[ACTION: <Nhãn nút> | <URL>]]
Các URL hợp lệ:
- Cửa hàng: /products | Combo AI: /ai-hub | Truy xuất: /traceability
- Tra cứu đơn / Đơn của tôi: /dashboard/customer?tab=orders | Hộp thư: /dashboard/customer?tab=messages
- Hội viên & Ví Voucher: /loyalty | /dashboard/customer?tab=vouchers
- Mua nhanh sản phẩm còn hàng (thay tên & mã lô đúng danh mục trên): /products?search=<Tên>&buy=<Mã_Lô>`;
}

function normalizeVi(str: string): string {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function hasWholeToken(norm: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(norm);
}

function matchesAny(norm: string, patterns: string[]): boolean {
  return patterns.some((p) => (p.includes(" ") ? norm.includes(p) : hasWholeToken(norm, p)));
}

function buildSmartFallbackReply(userMessage: string, ctx: LiveStoreContext, hasImage: boolean): string {
  const normUser = normalizeVi(userMessage);
  const inStock = ctx.products.filter((p) => p.stockLeft > 0);

  if (hasImage) {
    return (
      "Dạ mình đã nhận được ảnh của bạn 📸! Tuy nhiên trình phân tích ảnh chuyên sâu AI Vision cần Google Gemini API Key đang hoạt động.\n\n" +
      "- Nếu nông sản có dấu hiệu dập nát hoặc không đạt chuẩn tươi sạch khi nhận hàng, bạn được **đổi trả 1-đổi-1 miễn phí hoặc hoàn tiền 100% trong 24 giờ**.\n" +
      "- Bạn có thể vào **Đơn Mua → Khiếu nại / Hoàn tiền** để gửi ảnh trực tiếp cho Chủ vườn và Admin xử lý ngay!\n\n" +
      "[[ACTION: 📦 Gửi Khiếu Nại Kèm Ảnh | /dashboard/customer?tab=messages]]\n" +
      "[[ACTION: ❓ Chính Sách Đổi Trả 24H | /faq]]"
    );
  }

  const wantsOrders =
    matchesAny(normUser, ["don hang", "don mua", "kiem tra don", "giao toi dau", "trang thai don"]) || /\bagri-/i.test(normUser);
  const wantsLoyalty = matchesAny(normUser, [
    "agriclub",
    "hoi vien",
    "tich diem",
    "diem cua toi",
    "bao nhieu diem",
    "voucher",
    "ma giam",
    "uu dai",
  ]);
  const wantsCatalog = matchesAny(normUser, [
    "con rau gi",
    "con mon gi",
    "hom nay co gi",
    "dang ban",
    "ton kho",
    "con hang",
    "san pham nao",
    "rau cu gi",
  ]);

  if (wantsOrders || wantsLoyalty || wantsCatalog) {
    const sections: string[] = [];
    const actions: string[] = [];

    if (wantsCatalog) {
      const topProducts = inStock.slice(0, 6);
      if (topProducts.length === 0) {
        sections.push("🌱 **Kho nông sản:** Hiện kho đang cập nhật lại số lượng cho đợt thu hoạch mới sáng nay.");
      } else {
        const listText = topProducts
          .map(
            (p) =>
              `- **${p.name}**: **${p.currentPrice.toLocaleString("vi-VN")} đ/${p.unit}** · Còn **${p.stockLeft}** ${p.unit} *(${
                p.batchCode ? `Lô \`${p.batchCode}\` · ` : ""
              }${p.cert})*`
          )
          .join("\n");
        sections.push(`🌱 **Nông sản sạch đang còn hàng (${inStock.length} món cập nhật trực tiếp):**\n${listText}`);
        topProducts.slice(0, 2).forEach((p) => actions.push(productActionLine(p)));
      }
    }

    if (wantsOrders) {
      if (ctx.isAuthenticated && ctx.orders.length > 0) {
        const orderLines = ctx.orders
          .slice(0, 4)
          .map(
            (o) =>
              `- **#${o.orderCode}** — **${orderStatusLabel(o.status)}** · ${o.total.toLocaleString("vi-VN")} đ\n  + Món: ${o.itemsSummary}${
                o.driverName ? `\n  + Tài xế phụ trách: ${o.driverName}${o.driverPhone ? ` (${o.driverPhone})` : ""}` : ""
              }`
          )
          .join("\n");
        sections.push(`📦 **Đơn hàng thực tế gần nhất của bạn:**\n${orderLines}`);
        actions.push(
          `[[ACTION: 📦 Xem Chi Tiết Đơn #${ctx.orders[0].orderCode} | /dashboard/customer?tab=orders&order=${encodeURIComponent(
            ctx.orders[0].orderCode
          )}]]`
        );
      } else if (ctx.isAuthenticated) {
        sections.push("📦 **Đơn hàng của bạn:** Tài khoản hiện chưa có đơn hàng nào.");
        actions.push("[[ACTION: 🤖 AI Gợi Ý Combo Theo Ngân Sách | /ai-hub]]");
      } else {
        sections.push("📦 **Tra cứu đơn hàng:** Bạn vui lòng đăng nhập hoặc nhập Mã đơn + SĐT tại trang Tra cứu đơn.");
        actions.push("[[ACTION: 🔍 Tra Cứu Mã Đơn Hàng | /orders]]");
      }
    }

    if (wantsLoyalty) {
      const formatVoucherDetail = (v: VoucherEntry) => {
        const discountText = /gi[ảa]m|freeship/i.test(v.discount) ? v.discount : `Giảm ${v.discount}`;
        const minOrderText = /^\d+$/.test(v.minOrder.trim()) ? `đơn từ ${Number(v.minOrder).toLocaleString("vi-VN")} đ` : v.minOrder;
        return `- \`${v.code}\`: ${v.title} (**${discountText}**, ${minOrderText})`;
      };
      const voucherLines =
        ctx.vouchers.length > 0
          ? ctx.vouchers
              .slice(0, 4)
              .map(formatVoucherDetail)
              .join("\n")
          : "- `FREESHIP`, `AGRI30`, `VIPGOLD`";

      if (ctx.isAuthenticated && ctx.loyalty) {
        sections.push(
          `👑 **Hội viên AgriClub của ${ctx.userName || "bạn"}:**\n` +
            `- **Hạng hiện tại:** **${ctx.loyalty.tier}** (${ctx.loyalty.pointsMultiplier}x điểm) · **${ctx.loyalty.currentPoints} điểm khả dụng**\n` +
            `- **Tổng chi tiêu:** **${ctx.loyalty.totalSpent.toLocaleString("vi-VN")} đ**` +
            (ctx.loyalty.nextTier !== "MAX"
              ? ` (Mục tiêu lên **${ctx.loyalty.nextTier}**: ${ctx.loyalty.nextTierThreshold.toLocaleString("vi-VN")} đ)`
              : "") +
            `\n\n**Voucher đang hoạt động:**\n${voucherLines}`
        );
        actions.push("[[ACTION: 👑 Đổi Điểm & Xem Đặc Quyền | /loyalty]]");
        actions.push("[[ACTION: 🎁 Ví Voucher Của Tôi | /dashboard/customer?tab=vouchers]]");
      } else {
        sections.push(
          `👑 **Hội viên AgriClub (10.000đ = 1 điểm) & Voucher đang áp dụng:**\n` +
            `- 4 cấp hạng: **BRONZE** (x1.0), **SILVER** (≥1tr, x1.2), **GOLD** (≥3tr, x1.5), **DIAMOND** (≥7tr, x2.0).\n${voucherLines}`
        );
        actions.push("[[ACTION: 👑 Xem Chi Tiết AgriClub | /loyalty]]");
      }
    }

    if (wantsCatalog) {
      actions.push("[[ACTION: 🛒 Xem Toàn Bộ Cửa Hàng | /products]]");
    }
    return `Dạ chào ${ctx.userName || "bạn"}! Dưới đây là thông tin cập nhật trực tiếp từ hệ thống:\n\n${sections.join("\n\n")}\n\n${actions.slice(0, 3).join("\n")}`;
  }

  // 4. Đổi trả / Khiếu nại
  if (matchesAny(normUser, ["doi tra", "hoan tien", "khieu nai", "1 doi 1", "dap nat", "hu hong", "tra hang"])) {
    return (
      "Dạ chào bạn! 🛡️ **Chính sách Đổi trả 1-đổi-1 & Hoàn tiền 24H**:\n\n" +
      "- Áp dụng trong **24 giờ** từ lúc nhận hàng nếu nông sản dập nát, hư hỏng hoặc sai loại (không cần trả lại hàng hỏng).\n" +
      "- Bạn vào **Đơn Mua → Khiếu nại / Hoàn tiền**, tải ảnh thực tế lên để AI Vision kiểm tra nhanh và Admin/Nhà vườn hoàn tiền VietQR trong **2 giờ**.\n\n" +
      "[[ACTION: 📦 Gửi Khiếu Nại / Chat Tổng Đài | /dashboard/customer?tab=messages]]\n" +
      "[[ACTION: ❓ Xem FAQ Đổi Trả | /faq]]"
    );
  }

  // 5. Ship / Chuỗi lạnh
  if (matchesAny(normUser, ["phi ship", "freeship", "giao hang", "van chuyen", "xe lanh", "khung gio", "ship"])) {
    return (
      "Dạ chào bạn! ❄️ **Giao hàng Chuỗi lạnh AgriCold-Chain (2°C – 5°C)**:\n\n" +
      "- Phí ship đồng giá **25.000 đ/đơn**, **MIỄN PHÍ SHIP** đơn từ **150.000 đ** hoặc dùng mã `FREESHIP`.\n" +
      "- Giao nhanh 3 khung giờ: **08:00–11:00**, **14:00–17:00**, **18:00–21:00**.\n\n" +
      "[[ACTION: 🛒 Mua Nông Sản Ngay | /products]]\n" +
      "[[ACTION: ❓ Xem FAQ Giao Hàng | /faq]]"
    );
  }

  // 6. QR Truy xuất nguồn gốc
  if (matchesAny(normUser, ["truy xuat", "qr", "gs1", "nguon goc", "vietgap", "globalgap", "kiem dinh"])) {
    return (
      "Dạ chào bạn! 🔍 Mọi nông sản trên **AgriTrace** đều dán tem **QR chuẩn GS1** minh bạch từ nông trại tới bàn ăn: chứng nhận **VietGAP/GlobalGAP**, nhật ký canh tác, kiểm nghiệm **BVTV = 0** và nhiệt độ kho lạnh/xe lạnh IoT.\n\n" +
      "[[ACTION: 🔍 Quét & Tra Cứu Tem QR | /traceability]]\n" +
      "[[ACTION: ❓ Xem FAQ Truy Xuất | /faq]]"
    );
  }

  // 7. Tìm kiếm khớp động theo tên sản phẩm thực tế trong DB
  const matchedProducts = ctx.products.filter((p) => {
    const hay = normalizeVi(`${p.name} ${p.batchCode} ${p.origin} ${p.categoryCode || ""}`);
    const words = normUser.split(/[\s,;?.!]+/).filter((w) => w.length >= 2);
    return words.some((w) => hay.includes(w));
  });
  if (matchedProducts.length > 0 && !matchesAny(normUser, ["xin chao", "hello", "hi", "chao", "ban la ai"])) {
    const topMatches = matchedProducts.slice(0, 3);
    const lines = topMatches
      .map(
        (p) =>
          `- **${p.name}**: **${p.currentPrice.toLocaleString("vi-VN")} đ/${p.unit}** · ${
            p.stockLeft > 0 ? `Còn **${p.stockLeft}** ${p.unit}` : "Tạm hết hàng"
          } · Nguồn: ${p.origin} · Mã lô \`${p.batchCode}\``
      )
      .join("\n");
    const buttons = topMatches.filter((p) => p.stockLeft > 0).map(productActionLine).join("\n");
    return (
      `Dạ mình tra được các sản phẩm phù hợp đang niêm yết trên **AgriTrace**:\n\n${lines}\n\n` +
      `${buttons || "[[ACTION: 🛒 Xem Toàn Bộ Cửa Hàng | /products]]"}`
    );
  }

  // Default: tổng hợp thực tế từ Live Catalog
  const highlightLines = inStock
    .slice(0, 4)
    .map((p) => `- **${p.name}:** **${p.currentPrice.toLocaleString("vi-VN")} đ / ${p.unit}** *(Còn ${p.stockLeft})*`)
    .join("\n");
  return (
    `Dạ chào bạn! 🌱 **AgriTrace AI** sẵn sàng tra cứu kho hàng thật, đơn hàng của bạn, điểm AgriClub và hỗ trợ chọn món:\n\n${highlightLines}\n\n` +
    "- 🛡️ Đổi trả **1-đổi-1 trong 24H**, **Freeship từ 150.000 đ**, chuỗi lạnh **2°C–5°C**, Hotline **1900 888 666**.\n\n" +
    "[[ACTION: 🛒 Xem Cửa Hàng Nông Sản | /products]]\n" +
    "[[ACTION: 🤖 AI Gợi Ý Combo Nấu Ăn | /ai-hub]]\n" +
    "[[ACTION: 📦 Đơn Hàng & Hộp Thư | /dashboard/customer?tab=orders]]"
  );
}

function ensureGuaranteedActionButtons(userMessage: string, replyText: string, ctx: LiveStoreContext): string {
  const updatedReply = replyText.trim();
  if (/\[\[ACTION:/i.test(updatedReply)) {
    return updatedReply;
  }
  const normUser = normalizeVi(userMessage);
  if (matchesAny(normUser, ["don hang", "don mua", "kiem tra don"])) {
    return `${updatedReply}\n\n[[ACTION: 📦 Xem Đơn Mua Của Tôi | /dashboard/customer?tab=orders]]`;
  }
  if (matchesAny(normUser, ["voucher", "diem", "agriclub", "hoi vien"])) {
    return `${updatedReply}\n\n[[ACTION: 👑 Hạng Hội Viên AgriClub | /loyalty]]\n[[ACTION: 🎁 Ví Voucher Của Tôi | /dashboard/customer?tab=vouchers]]`;
  }
  if (matchesAny(normUser, ["qr", "gs1", "truy xuat", "vietgap"])) {
    return `${updatedReply}\n\n[[ACTION: 🔍 Tra Cứu Tem QR GS1 | /traceability]]`;
  }
  const firstInStock = ctx.products.find((p) => p.stockLeft > 0);
  return `${updatedReply}\n\n${firstInStock ? productActionLine(firstInStock) + "\n" : ""}[[ACTION: 🛒 Xem Toàn Bộ Nông Sản | /products]]`;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      messages,
      apiKey: userApiKey,
      authToken,
      userEmail,
      userName,
      imageDataUrl,
    } = body as {
      messages: Array<{ role: string; content: string; imageDataUrl?: string }>;
      apiKey?: string;
      authToken?: string;
      userEmail?: string;
      userName?: string;
      imageDataUrl?: string;
    };

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json({ error: "Messages array is required." }, { status: 400 });
    }

    const lastUserMessage =
      [...messages].reverse().find((m) => m.role === "user")?.content || "";

    const liveContext = await fetchLiveStoreContext({
      authToken,
      userEmail,
      userName,
      lastUserMessage,
    });

    const latestImage = parseDataUrlImage(
      imageDataUrl || [...messages].reverse().find((m) => m.imageDataUrl)?.imageDataUrl
    );

    const apiKey = resolveGeminiApiKey(userApiKey);
    if (!apiKey) {
      return NextResponse.json({
        reply: buildSmartFallbackReply(lastUserMessage, liveContext, Boolean(latestImage)),
        model: "agritrace-live-advisor",
      });
    }

    const contents: GeminiContent[] = messages.map((m, idx) => {
      const parts: GeminiPart[] = [{ text: m.content || "Hãy xem hình ảnh này giúp tôi." }];
      const img = parseDataUrlImage(m.imageDataUrl) || (idx === messages.length - 1 ? latestImage : null);
      if (img && m.role === "user") {
        parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } });
      }
      return {
        role: m.role === "assistant" ? "model" : "user",
        parts,
      };
    });

    const geminiResult = await callGeminiMultimodal({
      apiKey,
      systemInstruction: buildSystemInstruction(liveContext),
      contents,
      temperature: 0.5,
      maxOutputTokens: 1000,
      timeoutMs: 8000,
    });

    if (!geminiResult?.text) {
      return NextResponse.json({
        reply: buildSmartFallbackReply(lastUserMessage, liveContext, Boolean(latestImage)),
        model: "agritrace-live-advisor",
      });
    }

    return NextResponse.json({
      reply: ensureGuaranteedActionButtons(lastUserMessage, geminiResult.text, liveContext),
      model: geminiResult.model,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    console.error("Chat API route error:", error);
    return NextResponse.json({ error: "SERVER_ERROR", message }, { status: 500 });
  }
}
