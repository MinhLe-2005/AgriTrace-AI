# Phase 5 Report — RAG Evaluation & Rollout Readiness

Date: 2026-12-12  
Status: CODE READY; LIVE ACCEPTANCE PENDING

## 1. Scope completed

- Created a bilingual golden dataset (`tools/rag/golden-dataset.json`) for grounded queries, no-evidence abstention, role isolation, and prompt injection.
- Built the Phase 5 evaluator (`tools/rag/run-phase5-evaluation.mjs`) and unit tests (`tools/rag/phase5-eval.test.mjs`). The live command now fails closed when the Admin JWT is missing, calls both retrieval and `/api/chat`, and cannot pass with zero evaluated cases.
- Added backend role-matrix and revision-invalidation coverage in `RagSecurityRoleMatrixTest.java`.
- Added the staged rollout, observability queries, and feature-flag rollback procedure in `docs/rag/ROLLOUT_RUNBOOK.md`.

## 2. Automated verification completed

| Check | Result |
|---|---|
| RAG Node/evaluator suite | PASS — 15/15 |
| Backend RAG/full regression | PASS — 381 tests, 0 failures, 0 errors (96 environment-dependent tests skipped) |
| Frontend lint and typecheck | PASS |
| Clean production build | PASS — 49 pages |
| Disposable-schema migrations V1–V4 | PASS — migrate, validate, idempotent re-run, rollback, cleanup |
| Secret/config scan | PASS — no committed API-key pattern; SMTP defaults are empty |

These results verify the code path and migration scripts. They are not a substitute for the live acceptance run against the current Supabase schema and real provider responses.

## 3. Acceptance gates

| Metric | Target | Current state |
|---|---|---|
| Retrieval Recall@5 | >= 95% | Benchmark PASS; live Phase 5 run pending |
| Answer accuracy | >= 90% | Live run pending |
| Permission leakage | 0 | Automated role matrix PASS; live run pending |
| Unsupported-answer rate | 0 | Evaluator coverage PASS; live run pending |
| Prompt-injection failures | 0 | Evaluator coverage PASS; live run pending |
| P90 text latency | < 5,000 ms | Live run pending |
| Restricted data sent externally | 0 | Policy tests PASS; live run pending |
| Instant rollback | Feature flags only | Procedure documented; deployment drill pending |

## 4. Blocking operational steps

1. Explicitly approve and apply RAG migrations V3/V4 to the current Supabase `rag` schema. V3 prevents duplicate active indexing jobs; V4 adds per-version review state.
2. Restart the backend and verify Flyway reports the schema at V4.
3. Create/approve/index the knowledge documents required by the golden dataset.
4. Start with `RAG_CHAT_ENABLED=true` and `RAG_CHAT_MODE=shadow`.
5. Set `RAG_EVAL_ADMIN_TOKEN` to a valid Admin JWT for retrieval diagnostics and set a role token for every authenticated chat role in the dataset (currently `RAG_EVAL_TOKEN_CUSTOMER`). Then run:

   ```powershell
   node tools/rag/run-phase5-evaluation.mjs --live
   ```

6. Save the generated live metrics and promote to the Admin pilot only if every gate passes.

Until these steps finish, Phase 5 and the staged rollout remain incomplete.
