ALTER TABLE ${rag_schema}.knowledge_documents
    ADD COLUMN IF NOT EXISTS allow_external_processing BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE ${rag_schema}.knowledge_documents
SET allow_external_processing = TRUE
WHERE sensitivity = 'PUBLIC';

INSERT INTO ${rag_schema}.knowledge_embedding_profiles (
    code, provider, model, dimensions, external_processing, active
) VALUES (
    'gemini-embedding-001-1024',
    'GEMINI',
    'gemini-embedding-001',
    1024,
    TRUE,
    TRUE
) ON CONFLICT (code) DO NOTHING;
