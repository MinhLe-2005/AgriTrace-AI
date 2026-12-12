import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { loadProjectEnvironment } from "./env-loader.mjs";

function commandAvailable(command, args = ["--version"]) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true });
  return !result.error && result.status === 0;
}

export function collectPhase0Checks(rootDirectory = process.cwd(), environment = process.env) {
  const checks = [];
  const add = (name, status, detail) => checks.push({ name, status, detail });
  const composeOverride = resolve(rootDirectory, "compose.rag.yaml");
  const smokeSql = resolve(rootDirectory, "tools", "rag", "pgvector-smoke.sql");
  const knowledgeBase = resolve(rootDirectory, "docs", "AgriTrace_AI_Knowledge_Base.txt");

  if (existsSync(composeOverride)) {
    const composeText = readFileSync(composeOverride, "utf8");
    add(
      "pgvector-compose-override",
      composeText.includes("pgvector/pgvector:pg16") ? "PASS" : "FAIL",
      "compose.rag.yaml declares the pgvector PostgreSQL 16 image."
    );
  } else {
    add("pgvector-compose-override", "FAIL", "compose.rag.yaml is missing.");
  }

  add(
    "pgvector-smoke-sql",
    existsSync(smokeSql) ? "PASS" : "FAIL",
    existsSync(smokeSql) ? "Smoke SQL is present." : "Smoke SQL is missing."
  );
  add(
    "knowledge-base-seed",
    existsSync(knowledgeBase) && readFileSync(knowledgeBase, "utf8").trim().length > 0 ? "PASS" : "FAIL",
    "The existing AgriTrace knowledge base is available as an initial benchmark source."
  );

  const dockerAvailable = commandAvailable("docker", ["version", "--format", "{{.Server.Version}}"]);
  const remotePostgresConfigured = environment.SPRING_DATASOURCE_URL?.trim().startsWith("jdbc:postgresql://");
  add(
    "postgres-vector-runtime",
    dockerAvailable || remotePostgresConfigured ? "PASS" : "BLOCKED",
    dockerAvailable
      ? "Docker PostgreSQL runtime is available."
      : remotePostgresConfigured
        ? "A remote PostgreSQL endpoint is configured; live pgvector behavior must be verified separately."
        : "No local or remote PostgreSQL endpoint is configured."
  );

  const externalConfigured = Boolean(
    environment.GEMINI_API_KEY?.trim() &&
      environment.RAG_EXTERNAL_EMBEDDING_ENDPOINT?.trim() &&
      environment.RAG_EXTERNAL_EMBEDDING_MODEL?.trim() &&
      environment.RAG_EXTERNAL_EMBEDDING_DIMENSIONS?.trim()
  );
  add(
    "external-embedding-profile",
    externalConfigured ? "PASS" : "BLOCKED",
    externalConfigured ? "An external embedding candidate is configured." : "No external embedding candidate is configured."
  );

  const localConfigured = Boolean(environment.RAG_LOCAL_EMBEDDING_ENDPOINT?.trim());
  add(
    "local-embedding-profile",
    localConfigured ? "PASS" : "SKIPPED",
    localConfigured
      ? "A local embedding endpoint is configured."
      : "Local embedding is intentionally deferred for the external-only development profile."
  );

  return checks;
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll("\\", "/")}` || process.argv[1]?.endsWith("phase0-probe.mjs")) {
  const checks = collectPhase0Checks(process.cwd(), loadProjectEnvironment());
  const summary = {
    pass: checks.filter((check) => check.status === "PASS").length,
    fail: checks.filter((check) => check.status === "FAIL").length,
    blocked: checks.filter((check) => check.status === "BLOCKED").length,
    skipped: checks.filter((check) => check.status === "SKIPPED").length,
  };
  process.stdout.write(`${JSON.stringify({ summary, checks }, null, 2)}\n`);
  process.exitCode = summary.fail > 0 ? 1 : summary.blocked > 0 ? 2 : 0;
}

