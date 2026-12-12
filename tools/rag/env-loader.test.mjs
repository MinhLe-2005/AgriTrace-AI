import test from "node:test";
import assert from "node:assert/strict";

import { parseEnvText } from "./env-loader.mjs";

test("parseEnvText reads quoted values without logging or expanding secrets", () => {
  const values = parseEnvText(`
    # comment
    GEMINI_API_KEY="test-secret"
    RAG_ENABLED=true
    export RAG_EXTERNAL_EMBEDDING_MODEL='gemini-embedding-001'
  `);

  assert.deepEqual(values, {
    GEMINI_API_KEY: "test-secret",
    RAG_ENABLED: "true",
    RAG_EXTERNAL_EMBEDDING_MODEL: "gemini-embedding-001",
  });
});
