DROP INDEX IF EXISTS ${rag_schema}.idx_knowledge_versions_review;

ALTER TABLE ${rag_schema}.knowledge_document_versions
    DROP CONSTRAINT IF EXISTS ck_knowledge_version_review_status,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS review_note,
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS review_status;
