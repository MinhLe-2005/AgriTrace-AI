import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

const ragChatPath = path.resolve("frontend/src/lib/rag-chat.ts");
const routePath = path.resolve("frontend/src/app/api/chat/route.ts");
const widgetPath = path.resolve("frontend/src/components/ai-chat/gemini-chat-widget.tsx");

test("Phase 4 RAG chat helper enforces feature flag, restricted policy, grounding, and admin-only diagnostics", () => {
  const source = fs.readFileSync(ragChatPath, "utf8");
  assert.match(source, /export function resolveRagChatMode/);
  assert.match(source, /RAG_CHAT_ENABLED/);
  assert.match(source, /RAG_CHAT_MODE/);
  assert.match(source, /if \(mode === "enabled"\) return "enabled";\s*return "off";/);
  assert.match(source, /highestSensitivity === "RESTRICTED"/);
  assert.match(source, /return "EXTRACTIVE_ONLY"/);
  assert.match(source, /<RETRIEVED_KNOWLEDGE_DATA>/);
  assert.match(source, /PROMPT INJECTION/i);
  assert.match(source, /Dữ liệu Live API.*LUÔN ĐƯỢC ƯU TIÊN/i);
  assert.match(source, /if \(!rag \|\| !rag\.diagnostics\)\s*\{\s*return null;/);
});

test("Chat API route runs RAG in parallel with live store context and respects RESTRICTED & rollback flags", () => {
  const source = fs.readFileSync(routePath, "utf8");
  assert.match(source, /const \[liveContext, ragResult\] = await Promise\.all/);
  assert.match(source, /ragMode !== "off"/);
  assert.match(source, /selectGenerationRoute\(activeRagContext\) === "EXTRACTIVE_ONLY"/);
  assert.match(source, /agritrace-rag-restricted-extractive/);
  assert.match(source, /adminDiagnostics \? \{ ragDiagnostics: adminDiagnostics \} : \{\}/);
});

test("Chat widget renders RAG diagnostics strictly for ADMIN users", () => {
  const source = fs.readFileSync(widgetPath, "utf8");
  assert.match(source, /user\?\.roles\?\.includes\("ADMIN"\) && m\.ragDiagnostics/);
  assert.match(source, /RAG Diagnostics \(Admin\)/);
});
