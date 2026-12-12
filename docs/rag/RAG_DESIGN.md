# AgriTrace AI RAG Design

Status: Approved for phased implementation  
Approved by: Product owner  
Date: 2026-12-12

## 1. Understanding summary

- Extend the existing AgriTrace chatbot with retrieval-augmented generation; do not create a separate chatbot.
- Index curated documentation, public product/certification/traceability knowledge, role-restricted internal documents, and Admin-uploaded PDF/DOCX/TXT files.
- Use one chatbot with retrieval filtered by authenticated roles: Customer, Farmer, Warehouse, Distributor, and Admin.
- Uploaded documents follow Draft -> Review -> Published; repository/system sources synchronize automatically.
- Initial scale is below 1,000 documents and 50 concurrent users, with most text responses expected within five seconds.
- If retrieval is unavailable, use a valid cache and then fall back to the existing live API + Gemini/rule-based workflow.
- Acceptance requires at least 90% answer accuracy, abstention without sufficient evidence, and zero cross-role permission leakage.

## 2. Assumptions and non-goals

### Assumptions

- Live APIs remain authoritative for prices, stock, vouchers, loyalty, and order state. RAG complements rather than replaces them.
- Documents and questions may be Vietnamese or English.
- Vector storage and model providers are accessed through adapters so local and production environments may differ.
- Every document has a sensitivity classification that controls external embedding and generation.
- Regular users receive grounded answers without retrieval metadata; Admin may inspect sources and retrieval scores.
- Business Admins own content governance. Engineering owns ingestion, embedding, retrieval, monitoring, and evaluation.

### Phase-one non-goals

- OCR for scanned/image-only documents.
- Audio, video, and external website crawling.
- Autonomous business actions such as cancelling orders, applying vouchers, or mutating operational data.

## 3. Architecture

```text
Admin Knowledge UI
        |
Spring Boot Knowledge API
        |-- document workflow and versioning
        |-- PDF/DOCX/TXT parsing
        |-- classification and role policy
        |-- chunking and embedding routing
        |-- indexing, synchronization, audit
        |
PostgreSQL + pgvector
        |-- document/version metadata
        |-- chunks, full-text vectors, embeddings
        |-- permissions, jobs, audit

User -> Next.js /api/chat
             |-- existing live API context
             |-- Spring Boot RAG search with bearer token
             |-- Gemini or policy-compatible local generation
             `-- deterministic fallback
```

Spring Boot is the authority for document access. Next.js forwards the bearer token but never supplies trusted roles. Spring Security resolves the current user and roles before retrieval.

Primary components:

- `KnowledgeDocumentService`: metadata, versioning, and approval workflow.
- `DocumentStorageAdapter`: local and production object storage abstraction.
- `DocumentParserAdapter`: PDF, DOCX, and TXT extraction.
- `EmbeddingPolicyRouter`: selects an allowed embedding profile.
- `KnowledgeIndexingService`: chunking, embedding, and atomic publication.
- `KnowledgeRetrievalService`: role-filtered hybrid retrieval.
- `KnowledgeSyncService`: repository and stable system-source synchronization.
- `KnowledgeAuditService`: retrieval and access audit.
- `GenerationPolicyRouter`: prevents restricted context from reaching an external LLM.

## 4. Data model

### Core tables

- `knowledge_documents`: title, source type, status, sensitivity, language, current version, ownership, review/publication metadata.
- `knowledge_document_roles`: normalized role access rules.
- `knowledge_document_versions`: storage key, MIME type, size, SHA-256, parser version, indexing state.
- `knowledge_chunks`: sequence, heading path, page, content, token count, full-text search vector, embedding, embedding profile, metadata.
- `knowledge_embedding_profiles`: provider, model, dimension, external-processing policy, active state.
- `knowledge_sync_jobs`: ingestion/indexing attempts and failure details.
- `knowledge_retrieval_audits`: redacted query fingerprint, user/role, selected chunks, scores, latency, outcome.
- `knowledge_revisions`: monotonically increasing revision used for cache invalidation.

Chunks inherit access from their document. Retrieval filters by Published status, current version, and allowed roles in SQL before ranking. A new version is indexed in staging and becomes current only after every required chunk succeeds.

### Classification

- `PUBLIC`: guest/all-role retrieval; external processing allowed.
- `INTERNAL`: selected roles; external processing configurable per document.
- `RESTRICTED`: selected roles; local embedding and generation required.

## 5. Ingestion workflow

1. Admin uploads a file and supplies title, language, classification, and allowed roles.
2. Backend validates actual MIME, size, checksum, and safe filename.
3. Original file is stored through `DocumentStorageAdapter`.
4. Parser extracts structured text. Image-only files receive `OCR_REQUIRED` and are not indexed.
5. Admin previews extracted text and submits it for review.
6. Publishing creates a background indexing job.
7. Text is chunked by structure, embedded under the approved profile, and written to staging.
8. The version becomes current atomically; the knowledge revision increments.

Initial chunk target: 450-700 tokens with 80-120 token overlap, while preserving headings, lists, and table rows. Vietnamese and English text remain in their original language.

Repository sources synchronize by checksum. Only stable system knowledge such as descriptions, guidance, and certifications is indexed. Dynamic commerce/order values continue to come from live APIs.

## 6. Retrieval and answer flow

1. Next.js calls `POST /knowledge/search` with the user's bearer token.
2. Spring Boot resolves the user and roles.
3. The query is normalized and embedded once per accessible embedding profile.
4. Vector and PostgreSQL full-text retrieval run in parallel with permission filters applied in each query.
5. Results are combined with Reciprocal Rank Fusion, deduplicated, thresholded, and diversified by document.
6. The top 4-6 chunks form the context pack.
7. RAG retrieval and the existing live context fetch run concurrently.
8. Dynamic live data wins conflicts for price, stock, voucher, loyalty, and order state.
9. The generation policy selects Gemini, a local model, or an extractive response based on the retrieved classifications.
10. A grounding guard abstains if evidence is insufficient.

Production can cache retrieval in Redis by normalized query, role set, embedding profile set, and knowledge revision. Development defaults to the bounded in-memory adapter when Redis is not selected. Publishing, archiving, or permission changes increment the revision.

## 7. Embedding spaces and generation routing

Embeddings from different models are never compared directly. Every version has an immutable embedding profile. If a user may access multiple profiles, query embedding and retrieval run per profile in parallel; rank lists are merged using Reciprocal Rank Fusion.

Phase one supports at most two active profiles:

- External multilingual profile for PUBLIC and eligible INTERNAL documents.
- Local multilingual profile for private INTERNAL and RESTRICTED documents.

Model changes create new profiles and require controlled re-indexing. Model selection is based on the bilingual golden dataset rather than vendor claims alone.

Retrieved RESTRICTED content must not be sent to Gemini or another external generation provider. If no local generator is configured, return a policy-safe extractive response or abstain.

## 8. Security and failure behavior

- Authorization is enforced in Spring SQL retrieval, never by client-side filtering.
- Retrieved text is treated as untrusted data, not instructions, to resist document-borne prompt injection.
- Upload parsing disables macros, scripts, implicit external downloads, and unnecessary metadata.
- Production should add malware scanning before publication.
- Audit records redact PII and avoid retaining raw sensitive questions unless explicitly configured.
- Revoked/archived documents immediately disappear from retrieval even when retained for audit.
- Vector failure falls back to valid cache, then keyword search/live chatbot behavior.
- Query embedding failure permits keyword-only retrieval.
- Failed new versions never replace the current published version.
- Unsupported questions must produce an explicit no-evidence response.

## 9. Testing and acceptance

### Automated layers

- Unit: parser, chunker, policy routing, cache keys, hybrid fusion, thresholds, deduplication.
- Integration: pgvector storage/search, full-text search, workflow transitions, atomic version switching, role filters, archive/revocation.
- Security: full role-document matrix, cross-role cache isolation, prompt injection, external-provider policy.
- End-to-end: Admin upload through chatbot answer and Admin-only retrieval diagnostics.

### Golden evaluation

- Retrieval Recall@K >= 95%.
- Answer accuracy >= 90%.
- Permission leakage = 0.
- Unsupported-answer rate = 0 for the no-evidence set.
- P90 text latency < 5 seconds in the target environment.
- Successful fallback when vector storage, embedding, or Gemini is unavailable.

## 10. Rollout

1. Technical spike and provider benchmark.
2. Knowledge schema, storage, workflow, and Admin management.
3. Ingestion, chunking, embedding, and synchronization.
4. Hybrid retrieval, authorization, cache, and diagnostics.
5. Chatbot integration behind a feature flag.
6. Shadow evaluation, then Admin -> internal roles -> Customer rollout.

Disabling the feature flag restores the current chatbot workflow without dropping indexed data.

## 11. Decision log

| ID | Decision | Alternatives considered | Reason |
|---|---|---|---|
| D01 | Index all approved source classes and Admin uploads | Static FAQ only; public data only | Required product scope |
| D02 | One chatbot with role-filtered retrieval | Public/internal chatbot split | Reuses current UX while enforcing authorization |
| D03 | PostgreSQL + pgvector as primary vector store | Qdrant; Gemini File Search | Lowest operational overhead for current scale and stack |
| D04 | Keep a vector store adapter | Hard-code pgvector | Local/production capabilities are not yet fixed |
| D05 | Target <1,000 documents and <50 concurrent users | Early large-scale optimization | Confirmed initial scale; YAGNI |
| D06 | P90-style target of most responses under five seconds | Maximum accuracy regardless of latency | Confirmed balanced target |
| D07 | Cache then current-chatbot fallback | Hard failure; cache only | Confirmed availability behavior |
| D08 | Draft -> Review -> Published plus auto-sync | Direct publish; engineering-only ingestion | Governance and maintainability |
| D09 | Retrieval evidence visible only to Admin | Public citations | Confirmed product decision |
| D10 | Policy-based external processing | Always external; always local | Supports mixed sensitivity |
| D11 | Accuracy, abstention, and zero leakage gates | Accuracy only | Confirmed acceptance standard |
| D12 | No OCR/audio/video/crawling/actions in phase one | Full multimodal ingestion | Keeps first release bounded |
| D13 | Business Admin owns content; Engineering owns pipeline | Single-team ownership | Confirmed operating model |
| D14 | Vietnamese-English retrieval | Vietnamese only | Confirmed language scope |
| D15 | Hybrid vector + full-text retrieval | Vector-only; keyword-only | Better exact-code and semantic coverage |
| D16 | Multiple isolated embedding profiles merged by rank | Compare raw vectors across models | Required for provider/sensitivity routing |
| D17 | Development starts with Supabase pgvector and Gemini external embeddings; local embeddings are deferred | Block Phase 0 on a local runtime | Internal restricted-document ingestion is not enabled yet |
| D18 | Flyway uses an isolated `db/rag-migration` stream and `rag.flyway_schema_history` | Baseline or replay the incomplete legacy `public` migration chain | Prevent changes to the existing 81-table business schema |

## 12. Known implementation risks

- The current local compose image is plain PostgreSQL and must be upgraded or overridden with a pgvector-enabled image.
- Flyway is currently disabled while Hibernate uses `ddl-auto=update`; production-grade vector DDL needs an explicit migration strategy.
- Local/private generation infrastructure is not currently present.
- Role-filtered approximate indexes can reduce recall; begin with exact search at the approved small scale.
- Provider model/dimension changes require full re-indexing and must never be applied in place.

