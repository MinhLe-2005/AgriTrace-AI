CREATE TABLE ${rag_schema}.knowledge_documents (
    id UUID PRIMARY KEY,
    title VARCHAR(240) NOT NULL,
    description TEXT,
    source_type VARCHAR(24) NOT NULL,
    status VARCHAR(24) NOT NULL,
    sensitivity VARCHAR(24) NOT NULL,
    language VARCHAR(16) NOT NULL,
    current_version_id UUID,
    created_by VARCHAR(254) NOT NULL,
    reviewed_by VARCHAR(254),
    review_note VARCHAR(1000),
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_knowledge_document_source
        CHECK (source_type IN ('UPLOAD', 'REPOSITORY', 'SYSTEM')),
    CONSTRAINT ck_knowledge_document_status
        CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'PUBLISHED', 'ARCHIVED')),
    CONSTRAINT ck_knowledge_document_sensitivity
        CHECK (sensitivity IN ('PUBLIC', 'INTERNAL', 'RESTRICTED')),
    CONSTRAINT ck_knowledge_document_language
        CHECK (language IN ('VI', 'EN', 'MULTILINGUAL'))
);

CREATE TABLE ${rag_schema}.knowledge_document_roles (
    document_id UUID NOT NULL REFERENCES ${rag_schema}.knowledge_documents(id) ON DELETE CASCADE,
    role_name VARCHAR(24) NOT NULL,
    PRIMARY KEY (document_id, role_name),
    CONSTRAINT ck_knowledge_document_role
        CHECK (role_name IN ('ADMIN', 'USER', 'FARMER', 'WAREHOUSE', 'DISTRIBUTOR', 'CUSTOMER'))
);

CREATE TABLE ${rag_schema}.knowledge_document_versions (
    id UUID PRIMARY KEY,
    document_id UUID NOT NULL REFERENCES ${rag_schema}.knowledge_documents(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_key VARCHAR(700) NOT NULL UNIQUE,
    mime_type VARCHAR(120) NOT NULL,
    byte_size BIGINT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    parser_version VARCHAR(40),
    indexing_status VARCHAR(24) NOT NULL DEFAULT 'UPLOADED',
    indexing_error VARCHAR(1000),
    created_by VARCHAR(254) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_knowledge_document_version UNIQUE (document_id, version_number),
    CONSTRAINT ck_knowledge_version_size CHECK (byte_size > 0),
    CONSTRAINT ck_knowledge_indexing_status
        CHECK (indexing_status IN ('UPLOADED', 'PENDING', 'INDEXING', 'INDEXED', 'FAILED', 'OCR_REQUIRED'))
);

ALTER TABLE ${rag_schema}.knowledge_documents
    ADD CONSTRAINT fk_knowledge_current_version
    FOREIGN KEY (current_version_id)
    REFERENCES ${rag_schema}.knowledge_document_versions(id)
    DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE ${rag_schema}.knowledge_embedding_profiles (
    code VARCHAR(80) PRIMARY KEY,
    provider VARCHAR(40) NOT NULL,
    model VARCHAR(160) NOT NULL,
    dimensions INTEGER NOT NULL,
    external_processing BOOLEAN NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_knowledge_embedding_dimensions CHECK (dimensions > 0)
);

CREATE TABLE ${rag_schema}.knowledge_chunks (
    id UUID PRIMARY KEY,
    version_id UUID NOT NULL REFERENCES ${rag_schema}.knowledge_document_versions(id) ON DELETE CASCADE,
    sequence_number INTEGER NOT NULL,
    heading_path VARCHAR(700),
    page_number INTEGER,
    content TEXT NOT NULL,
    token_count INTEGER NOT NULL,
    embedding_profile_code VARCHAR(80) REFERENCES ${rag_schema}.knowledge_embedding_profiles(code),
    embedding extensions.vector(1024),
    search_vector TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content, ''))) STORED,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_knowledge_chunk_sequence UNIQUE (version_id, sequence_number),
    CONSTRAINT ck_knowledge_chunk_sequence CHECK (sequence_number >= 0),
    CONSTRAINT ck_knowledge_chunk_tokens CHECK (token_count > 0)
);

CREATE TABLE ${rag_schema}.knowledge_sync_jobs (
    id UUID PRIMARY KEY,
    document_id UUID REFERENCES ${rag_schema}.knowledge_documents(id) ON DELETE CASCADE,
    version_id UUID REFERENCES ${rag_schema}.knowledge_document_versions(id) ON DELETE CASCADE,
    job_type VARCHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    error_detail VARCHAR(2000),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_knowledge_job_status
        CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'))
);

CREATE TABLE ${rag_schema}.knowledge_retrieval_audits (
    id UUID PRIMARY KEY,
    query_fingerprint CHAR(64) NOT NULL,
    actor_id UUID,
    actor_email VARCHAR(254),
    actor_roles VARCHAR(500),
    selected_chunk_ids UUID[] NOT NULL DEFAULT '{}',
    scores JSONB NOT NULL DEFAULT '{}'::jsonb,
    latency_ms INTEGER,
    outcome VARCHAR(40) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ${rag_schema}.knowledge_revisions (
    id SMALLINT PRIMARY KEY DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_knowledge_single_revision CHECK (id = 1)
);

INSERT INTO ${rag_schema}.knowledge_revisions (id, revision)
VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX idx_knowledge_documents_status
    ON ${rag_schema}.knowledge_documents (status, updated_at DESC);
CREATE INDEX idx_knowledge_documents_sensitivity
    ON ${rag_schema}.knowledge_documents (sensitivity, status);
CREATE INDEX idx_knowledge_document_roles_role
    ON ${rag_schema}.knowledge_document_roles (role_name, document_id);
CREATE INDEX idx_knowledge_versions_document
    ON ${rag_schema}.knowledge_document_versions (document_id, version_number DESC);
CREATE INDEX idx_knowledge_chunks_version
    ON ${rag_schema}.knowledge_chunks (version_id, sequence_number);
CREATE INDEX idx_knowledge_chunks_search
    ON ${rag_schema}.knowledge_chunks USING GIN (search_vector);
CREATE INDEX idx_knowledge_jobs_status
    ON ${rag_schema}.knowledge_sync_jobs (status, created_at);
CREATE INDEX idx_knowledge_audits_created
    ON ${rag_schema}.knowledge_retrieval_audits (created_at DESC);
