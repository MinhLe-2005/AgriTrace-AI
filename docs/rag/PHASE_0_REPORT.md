# Phase 0 Report - RAG Technical Spike

Date: 2026-12-12  
Status: PASS - exit gate met

## 1. Scope completed

- Persisted the approved architecture, assumptions, risks, rollout, and Decision Log.
- Selected the current Supabase project as the development PostgreSQL endpoint.
- Verified pgvector and cosine-distance behavior through a read-only JDBC probe.
- Configured Gemini `gemini-embedding-001` as the external development embedding profile with 1024 dimensions.
- Added a reusable synthetic/public bilingual benchmark and provider-neutral Recall@K/MRR metrics.
- Updated the environment probe to load `backend/.env` without printing credentials and to support remote PostgreSQL plus an external-only profile.
- Approved an isolated Flyway strategy that manages only the empty `rag` schema.
- Explicitly deferred local embedding and restricted internal-document ingestion.

## 2. Tests and checks

### Automated tests

```powershell
node --test --experimental-test-isolation=none tools/rag/*.test.mjs
```

Result: **7 passed, 0 failed**.

Covered behavior:

- Cosine similarity validation and deterministic ranking.
- Recall@K and Mean Reciprocal Rank calculation.
- Invalid benchmark fixture rejection.
- Safe `.env` parsing.
- Bilingual fixture integrity and valid relevance labels.
- Credential redaction.
- Remote PostgreSQL and external-only profile detection.

### Environment probe

```powershell
node tools/rag/phase0-probe.mjs
```

Result: **5 PASS, 0 FAIL, 0 BLOCKED, 1 SKIPPED**.

The skipped item is local embedding, which is intentionally outside the current development scope.

### Supabase and pgvector

- Session pooler port 5432: PASS.
- TLS requirement in JDBC URL: PASS.
- TCP connectivity: PASS.
- JDBC authentication: PASS.
- pgvector version: `0.8.2` in schema `extensions`.
- `extensions.vector` cosine-distance query: PASS.
- Existing `rag` schema: present and empty.

### Gemini embedding smoke test

- Model: `gemini-embedding-001`.
- Requested/returned dimensions: 1024/1024.
- Single-request observed latency: 1,095 ms.
- Result: PASS.

### Bilingual external benchmark

```powershell
node tools/rag/run-external-benchmark.mjs
```

Dataset: 20 synthetic/public documents and 20 labeled queries split evenly across Vietnamese and English.

| Metric | Overall | Vietnamese | English |
|---|---:|---:|---:|
| Recall@5 | 100% | 100% | 100% |
| MRR | 0.95 | 1.00 | 0.90 |

- Document batch latency: 1,824 ms.
- Query batch latency: 1,417 ms.
- Total embedding latency: 3,241 ms.
- Client RSS before/after: 47.5/60.2 MB.
- Cases missing the relevant document in top 5: 0.
- Provider policy: `PUBLIC_AND_ADMIN_APPROVED_INTERNAL_ONLY`.

This synthetic benchmark proves provider/profile viability; the Phase 5 golden dataset remains responsible for production acceptance.

### Repository integrity

`git diff --check` completed without whitespace errors.

## 3. Acceptance gate

| Gate | Result |
|---|---|
| Approved design and decisions persisted | PASS |
| Selected pgvector endpoint and cosine query proven | PASS |
| External embedding profile returns 1024 dimensions | PASS |
| Bilingual Recall@5 threshold >= 95% | PASS - 100% |
| No unresolved runtime blocker | PASS |
| Migration strategy approved | PASS |
| Local embedding | SKIPPED - explicitly deferred |

Phase 1 may begin after its migration is first validated against a disposable RAG schema.

## 4. Problems, causes, and impact

### P0-01 - Legacy migration history cannot safely own `public`

- Evidence: 81 current `public` tables, no Flyway history, two different V11 files, and a legacy SQL chain that is not a full database reconstruction.
- Impact: enabling the default Flyway location or baselining the whole schema could validate incorrectly or damage startup reliability.
- Resolution: use only `classpath:db/rag-migration`, store history in `rag.flyway_schema_history`, and do not replay or baseline the legacy stream. See `MIGRATION_STRATEGY.md`.

### P0-02 - Local embedding is unavailable

- Cause: local embedding is not currently needed for development.
- Impact: `RESTRICTED` documents must not be ingested or sent to Gemini.
- Resolution: enforce the external provider policy now; add a local profile before restricted-document support.

### P0-03 - Hard-coded SMTP credential found outside RAG scope

- Impact: a committed application credential may be exposed.
- Resolution: rotate it and replace the hard-coded value with `MAIL_PASSWORD` from an ignored environment file before deployment.

## 5. Exact next step

Start Phase 1 by creating the isolated RAG Flyway configuration and first schema migration, validate it on a disposable schema, then add the document/version/chunk model and repository tests. No existing `public` table may be changed by that migration.

