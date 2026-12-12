import test from "node:test";
import assert from "node:assert/strict";

import { cases, documents } from "./external-benchmark-fixture.mjs";

test("external embedding fixture is bilingual and references valid unique documents", () => {
  const documentIds = documents.map((document) => document.id);
  assert.equal(new Set(documentIds).size, documents.length);
  assert.ok(cases.some((testCase) => testCase.language === "vi"));
  assert.ok(cases.some((testCase) => testCase.language === "en"));
  for (const testCase of cases) {
    assert.ok(testCase.relevantIds.every((id) => documentIds.includes(id)));
  }
});
