WITH duplicate_active_jobs AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY version_id
               ORDER BY created_at ASC, id ASC
           ) AS position
    FROM ${rag_schema}.knowledge_sync_jobs
    WHERE version_id IS NOT NULL
      AND status IN ('PENDING', 'RUNNING')
)
UPDATE ${rag_schema}.knowledge_sync_jobs job
SET status = 'CANCELLED',
    completed_at = CURRENT_TIMESTAMP,
    error_detail = 'Superseded by an earlier active indexing job',
    updated_at = CURRENT_TIMESTAMP
FROM duplicate_active_jobs duplicate
WHERE job.id = duplicate.id
  AND duplicate.position > 1;

CREATE UNIQUE INDEX uq_knowledge_sync_jobs_active_version
    ON ${rag_schema}.knowledge_sync_jobs (version_id)
    WHERE version_id IS NOT NULL
      AND status IN ('PENDING', 'RUNNING');
