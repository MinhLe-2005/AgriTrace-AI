-- Development/disaster rollback only. Back up document metadata and stored files before use.
DROP TABLE IF EXISTS ${rag_schema}.knowledge_retrieval_audits;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_sync_jobs;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_chunks;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_embedding_profiles;
ALTER TABLE IF EXISTS ${rag_schema}.knowledge_documents
    DROP CONSTRAINT IF EXISTS fk_knowledge_current_version;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_document_versions;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_document_roles;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_documents;
DROP TABLE IF EXISTS ${rag_schema}.knowledge_revisions;
