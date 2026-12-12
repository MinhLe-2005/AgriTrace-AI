export function resolveBackendApiBase(): string {
  const configured = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL;
  if (configured && configured.startsWith("http")) {
    return configured.replace(/\/$/, "");
  }
  return "http://localhost:8080/api/v1";
}

export function resolveGeminiApiKey(userApiKey?: string): string | null {
  const rawKey =
    userApiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY?.trim() ||
    "";
  if (!rawKey || (!rawKey.startsWith("AIza") && !rawKey.startsWith("AQ."))) {
    return null;
  }
  return rawKey;
}

export function parseDataUrlImage(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl.trim());
  if (!match) return null;
  return {
    mimeType: match[1],
    data: match[2],
  };
}

export interface GeminiPart {
  text?: string;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export async function callGeminiMultimodal(options: {
  apiKey: string;
  systemInstruction?: string;
  contents: GeminiContent[];
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  timeoutMs?: number;
  models?: string[];
}): Promise<{ text: string; model: string } | null> {
  // Gemini requires conversation history to start with a "user" turn and alternate roles.
  const sanitizedContents: GeminiContent[] = [];
  for (const entry of options.contents) {
    if (sanitizedContents.length === 0 && entry.role !== "user") {
      continue;
    }
    const prev = sanitizedContents[sanitizedContents.length - 1];
    if (prev && prev.role === entry.role) {
      prev.parts = [...prev.parts, ...entry.parts];
    } else {
      sanitizedContents.push({ role: entry.role, parts: [...entry.parts] });
    }
  }
  if (sanitizedContents.length === 0) return null;

  const candidateModels = options.models ?? [
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
    "gemini-flash-lite-latest",
  ];
  for (const model of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${options.apiKey}`;
      const payload: Record<string, unknown> = {
        contents: sanitizedContents,
        generationConfig: {
          temperature: options.temperature ?? 0.4,
          maxOutputTokens: options.maxOutputTokens ?? 1000,
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
        },
      };
      if (options.systemInstruction) {
        payload.system_instruction = {
          parts: [{ text: options.systemInstruction }],
        };
      }
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
      });
      if (!res.ok) {
        console.warn(`Gemini model ${model} returned HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      const parts = Array.isArray(data?.candidates?.[0]?.content?.parts)
        ? (data.candidates[0].content.parts as Array<{ text?: string; thought?: boolean }>)
        : [];
      const text = parts
        .filter((p) => !p?.thought && typeof p?.text === "string")
        .map((p) => p.text)
        .join("")
        .trim() || parts[0]?.text || "";
      if (text) {
        return { text, model };
      }
    } catch {
      // Try the next model
    }
  }
  return null;
}

export async function embedGeminiText(options: {
  apiKey: string;
  text: string;
  taskType?: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT";
  title?: string;
  outputDimensionality?: number;
  timeoutMs?: number;
}): Promise<number[] | null> {
  const cleanText = (options.text || "").trim();
  if (!cleanText) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${options.apiKey}`;
    const payload: Record<string, unknown> = {
      content: { parts: [{ text: cleanText.slice(0, 6000) }] },
      taskType: options.taskType ?? "RETRIEVAL_QUERY",
      outputDimensionality: options.outputDimensionality ?? 768,
    };
    if (options.title && options.taskType === "RETRIEVAL_DOCUMENT") {
      payload.title = options.title.slice(0, 200);
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const values = data?.embedding?.values;
    return Array.isArray(values) && values.length === (options.outputDimensionality ?? 768) ? values : null;
  } catch {
    return null;
  }
}

export async function syncPendingRagEmbeddings(options: {
  apiBase: string;
  apiKey: string;
  limit?: number;
}): Promise<number> {
  try {
    const res = await fetch(
      `${options.apiBase}/rag/pending-embeddings?limit=${options.limit ?? 20}`,
      { cache: "no-store", signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return 0;
    const json = (await res.json()) as {
      data?: Array<{ id: string; title: string; content: string; contentHash: string }>;
    };
    const pending = Array.isArray(json?.data) ? json.data : [];
    if (pending.length === 0) return 0;

    const embedded = await Promise.all(
      pending.map(async (item) => {
        const vector = await embedGeminiText({
          apiKey: options.apiKey,
          text: `${item.title}\n${item.content}`,
          taskType: "RETRIEVAL_DOCUMENT",
          title: item.title,
          timeoutMs: 6000,
        });
        return vector ? { id: item.id, contentHash: item.contentHash, embedding: vector } : null;
      })
    );
    const ready = embedded.filter((x): x is { id: string; contentHash: string; embedding: number[] } => x !== null);
    if (ready.length === 0) return 0;

    const saveRes = await fetch(`${options.apiBase}/rag/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: ready }),
      signal: AbortSignal.timeout(5000),
    });
    if (!saveRes.ok) return 0;
    const savedJson = (await saveRes.json()) as { data?: { updated?: number } };
    return Number(savedJson?.data?.updated ?? ready.length);
  } catch {
    return 0;
  }
}
