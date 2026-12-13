import test from "node:test";
import assert from "node:assert/strict";

import { cosineSimilarity, evaluateRetrieval, rankDocuments } from "./benchmark-lib.mjs";

test("cosineSimilarity validates dimensions and ranks identical directions first", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.throws(() => cosineSimilarity([1], [1, 2]), /equal dimensions/);

  const ranked = rankDocuments([1, 0], {
    unrelated: [0, 1],
    relevant: [0.9, 0.1],
  });
  assert.equal(ranked[0].id, "relevant");
});

test("evaluateRetrieval reports Recall@K and MRR", () => {
  const report = evaluateRetrieval({
    topK: 1,
    cases: [
      { id: "vi-order", relevantIds: ["order-policy"] },
      { id: "en-trace", relevantIds: ["trace-policy"] },
    ],
    queryEmbeddings: {
      "vi-order": [1, 0, 0],
      "en-trace": [0, 1, 0],
    },
    documentEmbeddings: {
      "order-policy": [0.95, 0.05, 0],
      "trace-policy": [0.05, 0.95, 0],
      unrelated: [0, 0, 1],
    },
  });

  assert.equal(report.caseCount, 2);
  assert.equal(report.recallAtK, 1);
  assert.equal(report.meanReciprocalRank, 1);
});

test("evaluateRetrieval rejects incomplete benchmark fixtures", () => {
  assert.throws(
    () =>
      evaluateRetrieval({
        cases: [{ id: "missing", relevantIds: ["doc"] }],
        queryEmbeddings: {},
        documentEmbeddings: { doc: [1, 0] },
      }),
    /Missing query embedding/
  );
});

