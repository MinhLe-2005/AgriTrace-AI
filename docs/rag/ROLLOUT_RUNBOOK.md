# AgriTrace AI RAG — Rollout & Rollback Runbook

Date: 2026-12-12  
Owner: Engineering + Business Admin

## 1. Feature Flags (`frontend/.env.local` or deployment environment)

| Variable | Values | Behavior |
|---|---|---|
| `RAG_CHAT_MODE` | `off` \| `shadow` \| `enabled` | Controls whether `/api/chat` skips RAG, runs RAG in shadow mode, or injects grounded RAG context. |
| `RAG_CHAT_ENABLED` | `true` \| `false` | Master kill switch (`false` forces `off` regardless of `RAG_CHAT_MODE`). |

The fail-safe default is `off`: missing or invalid values never enable RAG. Set `RAG_CHAT_ENABLED=true` together with an explicit `RAG_CHAT_MODE=shadow` or `enabled` to opt in.

## 2. Phased Rollout Procedure

1. **Pre-rollout sync**:
   - Confirm Flyway has applied RAG migrations through V4 before indexing.
   - Sign in as `ADMIN`, open `/dashboard/admin/knowledge`, upload or synchronize the approved knowledge documents.
   - Confirm every target version has review status `APPROVED`, indexing status `INDEXED`, and the document remains `PUBLISHED`.
2. **Stage A — Shadow Mode (`RAG_CHAT_MODE=shadow`)**:
   - Set `RAG_CHAT_ENABLED=true` and `RAG_CHAT_MODE=shadow`.
   - Next.js calls `POST /api/v1/knowledge/search` in parallel with live APIs, records redacted audits in `rag.knowledge_retrieval_audits`, and exposes `RAG Diagnostics (Admin)` to Admin users without changing user-facing replies.
   - Run live evaluation:
     ```powershell
     $env:RAG_EVAL_ADMIN_TOKEN = "<admin-jwt>"
     $env:RAG_EVAL_TOKEN_CUSTOMER = "<customer-jwt>"
     node tools/rag/run-phase5-evaluation.mjs --live
     ```
   - Verify gates: `Recall@5 >= 95%`, `Accuracy >= 90%`, `Permission leakage = 0`, `Unsupported rate = 0`, `P90 latency < 5000ms`.
3. **Stage B — Admin Pilot → Internal Roles (`FARMER`, `WAREHOUSE`, `DISTRIBUTOR`) → `CUSTOMER` / `GUEST`**:
   - Keep `RAG_CHAT_ENABLED=true` and switch `RAG_CHAT_MODE=enabled`.
   - Monitor `rag.knowledge_retrieval_audits` after each stage:
     ```sql
     SELECT outcome,
            COUNT(*) AS total,
            PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY latency_ms) AS p90_ms
     FROM rag.knowledge_retrieval_audits
     WHERE created_at >= NOW() - INTERVAL '24 hours'
     GROUP BY outcome
     ORDER BY total DESC;
     ```

## 3. Instant Rollback Drill

To roll back immediately without dropping any RAG tables, documents, or vectors:

1. Set `RAG_CHAT_MODE=off` (or `RAG_CHAT_ENABLED=false`) in `frontend/.env.local` (or hosting env) and restart/redeploy the Next.js server.
2. Verify `/api/chat` no longer calls `/api/v1/knowledge/search` and immediately serves the existing live API + Gemini/fallback workflow.
3. All `rag.*` tables, `rag.knowledge_retrieval_audits`, and uploaded files remain intact for root-cause investigation.
