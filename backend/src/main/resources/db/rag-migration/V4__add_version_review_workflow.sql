ALTER TABLE ${rag_schema}.knowledge_document_versions
    ADD COLUMN review_status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN reviewed_by VARCHAR(254),
    ADD COLUMN review_note VARCHAR(1000),
    ADD COLUMN reviewed_at TIMESTAMPTZ;

UPDATE ${rag_schema}.knowledge_document_versions version
SET review_status = CASE
    WHEN version.indexing_status = 'INDEXED' THEN 'APPROVED'
    WHEN version.id = document.current_version_id AND document.status IN ('APPROVED', 'PUBLISHED') THEN 'APPROVED'
    WHEN version.id = document.current_version_id AND document.status = 'IN_REVIEW' THEN 'IN_REVIEW'
    WHEN version.id = document.current_version_id AND document.status = 'REJECTED' THEN 'REJECTED'
    ELSE 'DRAFT'
END,
reviewed_by = CASE
    WHEN version.id = document.current_version_id THEN document.reviewed_by
    ELSE NULL
END,
review_note = CASE
    WHEN version.id = document.current_version_id THEN document.review_note
    ELSE NULL
END,
reviewed_at = CASE
    WHEN version.id = document.current_version_id THEN document.reviewed_at
    ELSE NULL
END
FROM ${rag_schema}.knowledge_documents document
WHERE version.document_id = document.id;

ALTER TABLE ${rag_schema}.knowledge_document_versions
    ADD CONSTRAINT ck_knowledge_version_review_status
    CHECK (review_status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED'));

CREATE INDEX idx_knowledge_versions_review
    ON ${rag_schema}.knowledge_document_versions (document_id, review_status, version_number DESC);
