-- Migration 0006: DB-backed idempotency_keys table (Wave 0 non-partitioned)
--
-- High-scale follow-up plan (DATABASE.md Q3):
--   Convert to daily/weekly range partitions on `expires_at` with
--   PRIMARY KEY (id, expires_at) and per-partition unique index on
--   (scope_key, method, route_key, idempotency_key) once write volume warrants it.

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id BIGSERIAL PRIMARY KEY,
  scope_key TEXT NOT NULL,
  method VARCHAR(10) NOT NULL,
  route_key TEXT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed')),
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  CONSTRAINT uq_idempotency_scope_route_key
    UNIQUE (scope_key, method, route_key, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at
  ON idempotency_keys (expires_at);
