export function resolveBackendApiBase(): string {
  const configured = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL;
  if (configured && configured.startsWith("http")) {
    return configured.replace(/\/$/, "");
  }
  return "http://localhost:8080/api/v1";
}

export function resolveGeminiApiKey(): string | null {
  const rawKey = process.env.GEMINI_API_KEY?.trim() || "";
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
