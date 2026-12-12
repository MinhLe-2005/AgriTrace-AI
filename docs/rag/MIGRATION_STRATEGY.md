# RAG Migration Strategy

Date: 2026-12-12  
Status: Approved; V1–V4 verified on a disposable schema, V3/V4 pending on the current Supabase schema

## Observed database state

- The current Supabase database contains 81 tables in `public`.
- pgvector `0.8.2` is enabled in the `extensions` schema and a cosine-distance query passes.
- The repository's legacy Flyway location has no corresponding `flyway_schema_history` table.
- The effects represented by migrations V1 through V11 are already present in the database.
- The legacy migration directory contains two different V11 migrations.
- The `rag` schema exists, contains zero tables, and has no Flyway history.
- Hibernate still uses `ddl-auto=update`; the legacy SQL chain is not a complete reconstruction of the 81-table database.

## Decision

Phase 1 will use an isolated Flyway stream for RAG only:

```yaml
spring:
  flyway:
    enabled: true
    locations: classpath:db/rag-migration
    default-schema: rag
    schemas: rag
    table: flyway_schema_history
    create-schemas: true
    clean-disabled: true
```

- New RAG migrations start at `backend/src/main/resources/db/rag-migration/V1__...sql`.
- Flyway history lives at `rag.flyway_schema_history`.
- RAG migrations use schema-qualified references for `rag` and `extensions.vector`.
- The legacy `classpath:db/migration` location is excluded from automatic execution.
- No baseline is created in `public`; existing business tables and the duplicate legacy V11 files are not replayed or claimed by the RAG migration stream.
- The development application user needs DDL permission in `rag`, but migrations must not modify existing `public` tables.

## Phase 1 validation gate

Before applying the first RAG migration to the current Supabase project:

1. Run it against a disposable empty `rag` schema or disposable database.
2. Assert that Flyway creates only objects in `rag` and its history table.
3. Run `flyway validate` and a second `migrate` to prove idempotent startup.
4. Verify Hibernate starts without altering the migrated RAG tables.
5. Verify rollback using an explicit, reviewed rollback SQL script on the disposable target.

The legacy migration stream remains technical debt and must be repaired separately before Flyway can own the full application schema.

## Current RAG migration set

| Version | Purpose | Disposable-schema verification | Current Supabase schema |
|---|---|---|---|
| V1 | Core knowledge schema and pgvector objects | PASS | Applied |
| V2 | Retrieval/indexing support added in Phase 2/3 | PASS | Applied |
| V3 | Cancel duplicate active jobs and enforce one active indexing job per version | PASS | Pending explicit approval |
| V4 | Add independent review state to each document version | PASS | Pending explicit approval |

V3/V4 do not alter existing `public` business tables. Applying them is still a persistent external database operation and therefore requires an explicit deployment approval and a post-migration Flyway validation.
