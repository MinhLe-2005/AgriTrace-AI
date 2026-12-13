import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { collectPhase0Checks } from "./phase0-probe.mjs";

test("phase-zero probe reports static prerequisites without exposing credentials", () => {
  const root = mkdtempSync(join(tmpdir(), "agritrace-rag-probe-"));
  mkdirSync(join(root, "tools", "rag"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "compose.rag.yaml"), "services:\n  postgres:\n    image: pgvector/pgvector:pg16\n");
  writeFileSync(join(root, "tools", "rag", "pgvector-smoke.sql"), "CREATE EXTENSION vector;\n");
  writeFileSync(join(root, "docs", "AgriTrace_AI_Knowledge_Base.txt"), "AgriTrace knowledge\n");

  const checks = collectPhase0Checks(root, {
    GEMINI_API_KEY: "test-secret-that-must-not-be-returned",
    RAG_EXTERNAL_EMBEDDING_ENDPOINT: "https://example.test/models/model:embedContent",
    RAG_EXTERNAL_EMBEDDING_MODEL: "model",
    RAG_EXTERNAL_EMBEDDING_DIMENSIONS: "1024",
    RAG_LOCAL_EMBEDDING_ENDPOINT: "http://127.0.0.1:11434/api/embed",
  });

  assert.equal(checks.find((check) => check.name === "pgvector-compose-override")?.status, "PASS");
  assert.equal(checks.find((check) => check.name === "external-embedding-profile")?.status, "PASS");
  assert.equal(checks.find((check) => check.name === "local-embedding-profile")?.status, "PASS");
  assert.equal(JSON.stringify(checks).includes("test-secret"), false);
});

test("phase-zero probe accepts remote PostgreSQL and an intentionally deferred local profile", () => {
  const checks = collectPhase0Checks(process.cwd(), {
    SPRING_DATASOURCE_URL: "jdbc:postgresql://example.test:5432/postgres?sslmode=require",
  });

  assert.equal(checks.find((check) => check.name === "postgres-vector-runtime")?.status, "PASS");
  assert.equal(checks.find((check) => check.name === "local-embedding-profile")?.status, "SKIPPED");
  assert.equal(JSON.stringify(checks).includes("example.test"), false);
});

