import { NextRequest, NextResponse } from "next/server";
import {
  embedGeminiText,
  resolveBackendApiBase,
  resolveGeminiApiKey,
} from "@/lib/ai-server";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { query?: string; topK?: number };
    const query = (body?.query || "").trim();
    if (!query) {
      return NextResponse.json({ matches: [], usedVector: false });
    }
    const apiBase = resolveBackendApiBase();
    const apiKey = resolveGeminiApiKey();
    const embedding = apiKey
      ? await embedGeminiText({
          apiKey,
          text: query,
          taskType: "RETRIEVAL_QUERY",
          timeoutMs: 5000,
        })
      : null;

    const res = await fetch(`${apiBase}/rag/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        embedding,
        topK: body?.topK ?? 5,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return NextResponse.json({ matches: [], usedVector: Boolean(embedding) }, { status: res.status });
    }
    const json = (await res.json()) as { data?: unknown[] };
    return NextResponse.json({
      matches: Array.isArray(json?.data) ? json.data : [],
      usedVector: Boolean(embedding),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Search failed";
    return NextResponse.json({ error: msg, matches: [] }, { status: 500 });
  }
}
