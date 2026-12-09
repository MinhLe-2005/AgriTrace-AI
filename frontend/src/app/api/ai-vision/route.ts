import { NextRequest, NextResponse } from "next/server";
import { callGeminiMultimodal, parseDataUrlImage, resolveGeminiApiKey } from "@/lib/ai-server";

export interface VisionInspectionResult {
  analyzedByAi: boolean;
  model: string;
  freshnessScore: number | null;
  damageLevel: "NONE" | "LOW" | "MEDIUM" | "HIGH" | "UNKNOWN";
  conditionLabel: string;
  observations: string[];
  suggestedSolution: "REFUND_MONEY" | "REPLACE_GOODS" | "VOUCHER" | "NO_ACTION";
  recommendedRefundPercent: number | null;
  summaryForAdmin: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      imageDataUrl,
      mode = "dispute",
      productNames = [],
      reason = "",
      orderCode = "",
      apiKey: userApiKey,
    } = body as {
      imageDataUrl?: string;
      mode?: "freshness" | "dispute";
      productNames?: string[];
      reason?: string;
      orderCode?: string;
      apiKey?: string;
    };

    const parsedImage = parseDataUrlImage(imageDataUrl);
    if (!parsedImage) {
      return NextResponse.json(
        { error: "INVALID_IMAGE", message: "Vui lòng chọn ảnh hợp lệ (PNG, JPG, WebP)." },
        { status: 400 }
      );
    }

    const apiKey = resolveGeminiApiKey(userApiKey);
    if (!apiKey) {
      const offlineResult: VisionInspectionResult = {
        analyzedByAi: false,
        model: "vision-unavailable",
        freshnessScore: null,
        damageLevel: "UNKNOWN",
        conditionLabel: "Chưa kích hoạt Gemini Vision API Key",
        observations: [
          "Ảnh bằng chứng đã được đính kèm thành công và sẵn sàng gửi trực tiếp cho Chủ Vườn & Admin đối soát.",
          "Hệ thống hiện chưa có GEMINI_API_KEY khả dụng để phân tích chi tiết hình ảnh tự động.",
        ],
        suggestedSolution: "REFUND_MONEY",
        recommendedRefundPercent: null,
        summaryForAdmin: "Khách đã đính kèm ảnh thực tế (chờ Admin/Chủ vườn kiểm tra trực tiếp).",
      };
      return NextResponse.json(offlineResult);
    }

    const contextLines = [
      mode === "dispute"
        ? "Mục đích: Kiểm tra ảnh bằng chứng khiếu nại chất lượng nông sản khách vừa mở thùng."
        : "Mục đích: Đánh giá độ tươi ngon và trạng thái bảo quản của nông sản trong ảnh.",
      orderCode ? `Mã đơn hàng: #${orderCode}` : "",
      productNames.length > 0 ? `Sản phẩm trong đơn: ${productNames.join(", ")}` : "",
      reason ? `Lý do khách chọn: ${reason}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = `Bạn là chuyên gia kiểm định chất lượng nông sản sạch (VietGAP / Chuỗi lạnh 2°C–5°C) của hệ thống AgriTrace.
Hãy quan sát thật kỹ bức ảnh đính kèm và trả về JSON thuần (KHÔNG bọc markdown) theo đúng schema sau:
{
  "freshnessScore": <số nguyên 0..100>,
  "damageLevel": <"NONE" | "LOW" | "MEDIUM" | "HIGH">,
  "conditionLabel": "<nhãn ngắn tiếng Việt, VD: Hư hỏng nặng / Dập nát rõ rệt | Héo nhẹ / Giảm độ tươi | Tươi đạt chuẩn>",
  "observations": ["<quan sát thực tế 1 trên ảnh>", "<quan sát thực tế 2 trên ảnh>", "<nhận xét về tình trạng bảo quản nếu thấy>"],
  "suggestedSolution": <"REFUND_MONEY" | "REPLACE_GOODS" | "VOUCHER" | "NO_ACTION">,
  "recommendedRefundPercent": <số nguyên: 0, 30, 50 hoặc 100>,
  "summaryForAdmin": "<tóm tắt khách quan 1-2 câu bằng tiếng Việt gửi Admin & Chủ vườn đối soát>"
}

Lưu ý:
- Chỉ mô tả những gì thực sự quan sát được trong ảnh; nếu ảnh tối/mờ hoặc không phải nông sản, đặt freshnessScore thấp hoặc ghi rõ trong observations.
${contextLines}`;

    const geminiResult = await callGeminiMultimodal({
      apiKey,
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            { inline_data: { mime_type: parsedImage.mimeType, data: parsedImage.data } },
          ],
        },
      ],
      temperature: 0.2,
      maxOutputTokens: 700,
      responseMimeType: "application/json",
      timeoutMs: 12000,
    });

    if (!geminiResult?.text) {
      return NextResponse.json({
        analyzedByAi: false,
        model: "vision-timeout",
        freshnessScore: null,
        damageLevel: "UNKNOWN",
        conditionLabel: "AI Vision tạm bận — ảnh vẫn hợp lệ để gửi đối soát",
        observations: ["Hệ thống chưa nhận được phản hồi kịp thời từ Gemini Vision. Ảnh của bạn vẫn được gửi thẳng cho Admin & Chủ vườn."],
        suggestedSolution: "REFUND_MONEY",
        recommendedRefundPercent: null,
        summaryForAdmin: "Khách đã đính kèm ảnh mở thùng (AI Vision timeout, Admin kiểm tra thủ công).",
      } satisfies VisionInspectionResult);
    }

    try {
      const cleanedJson = geminiResult.text
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleanedJson) as Partial<VisionInspectionResult>;
      const score =
        typeof parsed.freshnessScore === "number" && Number.isFinite(parsed.freshnessScore)
          ? Math.max(0, Math.min(100, Math.round(parsed.freshnessScore)))
          : null;
      const damage =
        parsed.damageLevel === "NONE" ||
        parsed.damageLevel === "LOW" ||
        parsed.damageLevel === "MEDIUM" ||
        parsed.damageLevel === "HIGH"
          ? parsed.damageLevel
          : "UNKNOWN";
      const solution =
        parsed.suggestedSolution === "REFUND_MONEY" ||
        parsed.suggestedSolution === "REPLACE_GOODS" ||
        parsed.suggestedSolution === "VOUCHER" ||
        parsed.suggestedSolution === "NO_ACTION"
          ? parsed.suggestedSolution
          : "REFUND_MONEY";

      const result: VisionInspectionResult = {
        analyzedByAi: true,
        model: geminiResult.model,
        freshnessScore: score,
        damageLevel: damage,
        conditionLabel: String(parsed.conditionLabel || "Đã phân tích chất lượng nông sản"),
        observations: Array.isArray(parsed.observations)
          ? parsed.observations.map((item) => String(item)).slice(0, 4)
          : [],
        suggestedSolution: solution,
        recommendedRefundPercent:
          typeof parsed.recommendedRefundPercent === "number"
            ? Math.max(0, Math.min(100, Math.round(parsed.recommendedRefundPercent)))
            : null,
        summaryForAdmin: String(parsed.summaryForAdmin || "Đã hoàn tất phân tích ảnh bằng chứng."),
      };
      return NextResponse.json(result);
    } catch {
      return NextResponse.json({
        analyzedByAi: true,
        model: geminiResult.model,
        freshnessScore: null,
        damageLevel: "UNKNOWN",
        conditionLabel: "Nhận xét từ Gemini Vision",
        observations: [geminiResult.text.slice(0, 280)],
        suggestedSolution: "REFUND_MONEY",
        recommendedRefundPercent: null,
        summaryForAdmin: geminiResult.text.slice(0, 220),
      } satisfies VisionInspectionResult);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Vision API error";
    return NextResponse.json({ error: "SERVER_ERROR", message }, { status: 500 });
  }
}
