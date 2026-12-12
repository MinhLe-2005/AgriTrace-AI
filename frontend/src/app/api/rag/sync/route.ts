import { NextRequest, NextResponse } from "next/server";
import {
  resolveBackendApiBase,
  resolveGeminiApiKey,
  syncPendingRagEmbeddings,
} from "@/lib/ai-server";

/**
 * Triggers backend knowledge ingestion (/rag/sync) with the caller's Admin JWT
 * and vectorizes any pending chunks using server-side Gemini embeddings (768-dim pgvector).
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const apiBase = resolveBackendApiBase();

    if (authHeader) {
      const syncRes = await fetch(`${apiBase}/rag/sync`, {
        method: "POST",
        headers: { Authorization: authHeader },
        signal: AbortSignal.timeout(10000),
      });
      if (!syncRes.ok) {
        const errText = await syncRes.text().catch(() => "");
        return NextResponse.json(
          { error: "BACKEND_SYNC_FAILED", message: errText || `HTTP ${syncRes.status}` },
          { status: syncRes.status }
        );
      }
    }

    const apiKey = resolveGeminiApiKey();
    let totalEmbedded = 0;
    if (apiKey) {
      for (let round = 0; round < 4; round++) {
        const count = await syncPendingRagEmbeddings({ apiBase, apiKey, limit: 25 });
        totalEmbedded += count;
        if (count < 25) break;
      }
    }

    const statsRes = await fetch(`${apiBase}/rag/stats`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const statsJson = statsRes.ok ? await statsRes.json() : null;

    return NextResponse.json({
      ok: true,
      embeddedNow: totalEmbedded,
      geminiKeyConfigured: Boolean(apiKey),
      stats: statsJson?.data ?? null,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Failed to sync RAG embeddings";
    return NextResponse.json({ error: "RAG_SYNC_ERROR", message: msg }, { status: 500 });
  }
}
