DELETE FROM ${rag_schema}.knowledge_embedding_profiles
WHERE code = 'gemini-embedding-001-1024';

ALTER TABLE ${rag_schema}.knowledge_documents
    DROP COLUMN IF EXISTS allow_external_processing;
