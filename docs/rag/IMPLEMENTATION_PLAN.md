# RAG Implementation Plan

This plan implements the approved design in `RAG_DESIGN.md`. A phase may advance only after its tests pass or its blockers are explicitly accepted.

## Phase 0 - Technical spike

- [x] Persist approved architecture and Decision Log.
- [x] Add a pgvector-enabled local Compose override and executable smoke SQL.
- [x] Add provider-neutral Recall@K/MRR benchmark primitives with automated tests.
- [x] Add a prerequisite probe that reports blockers without exposing credentials.
- [x] Prove pgvector extension and cosine retrieval on the selected Supabase development endpoint.
- [x] Confirm the selected hosted PostgreSQL candidate supports pgvector.
- [x] Run a bilingual external embedding benchmark; local embedding is explicitly deferred.
- [x] Record dimensions, latency, Recall@K, runtime memory, and provider policy.
- [x] Approve an isolated RAG migration strategy before persistent schema work.

Exit gate: actual vector query passes; at least one embedding profile reaches the initial retrieval threshold; no unresolved environment blocker.

Current status: **PASS**. See `PHASE_0_REPORT.md`.

## Phase 1 - Knowledge foundation

- [x] Database migrations and JPA model.
- [x] Document/version/role workflow APIs.
- [x] Storage adapter and safe upload validation.
- [x] Admin knowledge management UI.
- [x] Unit, repository, security, and API tests.

## Phase 2 - Ingestion

- [x] PDF/DOCX/TXT parser adapters.
- [x] Structural chunking and preview.
- [x] Embedding profiles and policy router.
- [x] Background indexing, retry, and atomic publication.
- [x] Repository/system synchronization.
- [x] Parser, chunking, policy, and failure-path tests.

## Phase 3 - Retrieval

- [x] Role-filtered exact vector retrieval.
- [x] PostgreSQL full-text retrieval.
- [x] Reciprocal Rank Fusion, thresholds, deduplication, diversity.
- [x] Redis cache adapter with revision invalidation and an explicit in-memory development fallback.
- [x] Admin retrieval diagnostics and audit.
- [x] Integration, leakage, cache-isolation, and latency tests.

## Phase 4 - Chatbot integration

- [x] Parallel RAG and live-context fetch.
- [x] Context conflict policy and grounding guard.
- [x] Generation policy routing.
- [x] Admin-only source diagnostics.
- [x] Feature flag and deterministic fallback.
- [ ] Live end-to-end chatbot and provider-failure acceptance run.

## Phase 5 - Evaluation and rollout

- [x] Bilingual golden dataset.
- [ ] Shadow mode evaluation report from live retrieval and `/api/chat` responses.
- [ ] Admin pilot.
- [ ] Internal role rollout.
- [ ] Customer rollout after acceptance gates.
- [ ] Monitoring dashboard verification and rollback drill.

## Reporting contract

Every phase report must include:

1. Scope completed and files changed.
2. Commands/tests run with pass/fail counts.
3. Acceptance gate status.
4. Problems, root causes, and impact.
5. Deferred work and the exact next step.

