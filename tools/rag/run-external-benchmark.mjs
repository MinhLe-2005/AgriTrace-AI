import { evaluateRetrieval } from "./benchmark-lib.mjs";
import { loadProjectEnvironment } from "./env-loader.mjs";
import { cases, documents } from "./external-benchmark-fixture.mjs";

const environment = loadProjectEnvironment();
const apiKey = environment.GEMINI_API_KEY?.trim();
const model = environment.RAG_EXTERNAL_EMBEDDING_MODEL?.trim();
const configuredEndpoint = environment.RAG_EXTERNAL_EMBEDDING_ENDPOINT?.trim();
const dimensions = Number(environment.RAG_EXTERNAL_EMBEDDING_DIMENSIONS);

if (!apiKey || !model || !configuredEndpoint || !Number.isInteger(dimensions) || dimensions < 1) {
  throw new Error("External embedding profile is incomplete in backend/.env.");
}

const batchEndpoint = configuredEndpoint.replace(/:embedContent$/, ":batchEmbedContents");
if (batchEndpoint === configuredEndpoint) {
  throw new Error("RAG_EXTERNAL_EMBEDDING_ENDPOINT must end with :embedContent.");
}

async function embedBatch(items, taskType) {
  const startedAt = performance.now();
  const response = await fetch(batchEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      requests: items.map((item) => ({
        model: `models/${model}`,
        content: { parts: [{ text: item.text }] },
        taskType,
        outputDimensionality: dimensions,
        ...(taskType === "RETRIEVAL_DOCUMENT" ? { title: item.id } : {}),
      })),
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const latencyMs = Math.round(performance.now() - startedAt);
  if (!response.ok) {
    throw new Error(`Gemini batch embedding returned HTTP ${response.status}.`);
  }
  const payload = await response.json();
  if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== items.length) {
    throw new Error("Gemini returned an unexpected embedding batch size.");
  }
  const embeddings = {};
  payload.embeddings.forEach((embedding, index) => {
    const values = embedding?.values;
    if (!Array.isArray(values) || values.length !== dimensions) {
      throw new Error(`Embedding ${items[index].id} does not have ${dimensions} dimensions.`);
    }
    embeddings[items[index].id] = values;
  });
  return { embeddings, latencyMs };
}

const memoryBefore = process.memoryUsage().rss;
const documentBatch = await embedBatch(documents, "RETRIEVAL_DOCUMENT");
const queryBatch = await embedBatch(
  cases.map((testCase) => ({ id: testCase.id, text: testCase.query })),
  "RETRIEVAL_QUERY"
);
const memoryAfter = process.memoryUsage().rss;

function metricsFor(selectedCases) {
  return evaluateRetrieval({
    cases: selectedCases,
    queryEmbeddings: queryBatch.embeddings,
    documentEmbeddings: documentBatch.embeddings,
    topK: 5,
  });
}

const overall = metricsFor(cases);
const vietnamese = metricsFor(cases.filter((testCase) => testCase.language === "vi"));
const english = metricsFor(cases.filter((testCase) => testCase.language === "en"));
const report = {
  provider: "gemini",
  model,
  dimensions,
  dataset: {
    classification: "synthetic-public",
    documents: documents.length,
    queries: cases.length,
    languages: ["vi", "en"],
  },
  latencyMs: {
    documentBatch: documentBatch.latencyMs,
    queryBatch: queryBatch.latencyMs,
    total: documentBatch.latencyMs + queryBatch.latencyMs,
  },
  clientMemoryMb: {
    before: Number((memoryBefore / 1024 / 1024).toFixed(1)),
    after: Number((memoryAfter / 1024 / 1024).toFixed(1)),
  },
  metrics: {
    overall: {
      recallAt5: overall.recallAtK,
      meanReciprocalRank: overall.meanReciprocalRank,
    },
    vi: {
      recallAt5: vietnamese.recallAtK,
      meanReciprocalRank: vietnamese.meanReciprocalRank,
    },
    en: {
      recallAt5: english.recallAtK,
      meanReciprocalRank: english.meanReciprocalRank,
    },
  },
  failedCases: overall.results
    .filter((result) => result.recallAtK < 1)
    .map((result) => ({ id: result.id, topIds: result.topIds })),
  providerPolicy: "PUBLIC_AND_ADMIN_APPROVED_INTERNAL_ONLY",
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (overall.recallAtK < 0.95) process.exitCode = 2;
