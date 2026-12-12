CREATE EXTENSION IF NOT EXISTS vector;

CREATE TEMP TABLE rag_vector_smoke (
    id TEXT PRIMARY KEY,
    embedding vector(3) NOT NULL
);

INSERT INTO rag_vector_smoke (id, embedding) VALUES
    ('nearest', '[1,0,0]'),
    ('middle',  '[0.5,0.5,0]'),
    ('farthest','[0,1,0]');

DO $$
DECLARE
    nearest_id TEXT;
BEGIN
    SELECT id
      INTO nearest_id
      FROM rag_vector_smoke
     ORDER BY embedding <=> '[0.9,0.1,0]'::vector
     LIMIT 1;

    IF nearest_id <> 'nearest' THEN
        RAISE EXCEPTION 'pgvector cosine smoke test failed: expected nearest, got %', nearest_id;
    END IF;
END
$$;

SELECT extversion AS pgvector_version
  FROM pg_extension
 WHERE extname = 'vector';

