# RAG technical-spike tools

## Environment probe

From the repository root:

```powershell
node --test --experimental-test-isolation=none tools/rag/*.test.mjs
node tools/rag/phase0-probe.mjs
```

The probe returns:

- exit `0`: all Phase 0 runtime prerequisites are available;
- exit `1`: a repository/configuration prerequisite failed;
- exit `2`: static checks pass but an external runtime/provider is blocked.

It loads `backend/.env`, reports whether credentials/endpoints are configured, and never prints their values. A remote PostgreSQL endpoint is accepted in place of Docker. The local embedding profile is intentionally skipped for the current external-only development scope.

## pgvector smoke test

Start the RAG PostgreSQL override:

```powershell
docker compose -f compose.yaml -f compose.rag.yaml up -d postgres
```

Run `tools/rag/pgvector-smoke.sql` with `psql` against the development database. The script fails unless cosine distance returns the expected nearest vector.

## Embedding benchmark metrics

`benchmark-lib.mjs` contains provider-neutral cosine ranking, Recall@K, and MRR calculations. Run the synthetic/public bilingual Gemini benchmark with:

```powershell
node tools/rag/run-external-benchmark.mjs
```

The runner reads the server-side external profile from `backend/.env`, requests 1024-dimensional document/query embeddings, and prints metrics without printing credentials or vectors.

