-- Migration 0002: support_grants table with hard Finance Lock CHECK constraint
--
-- Matches existing integer PK/FK types on temples(id) and users(id).
-- Follow-up ULID plan: when prefixed ULID TEXT COLLATE "C" PKs roll out in Wave 2+,
-- add parallel shadow IDs (`sgr_`, `tmp_`, `usr_`) via expand-and-contract.

CREATE TABLE IF NOT EXISTS support_grants (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  approved_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_exec_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  otp_verified_at TIMESTAMPTZ NULL,
  finance_locked BOOLEAN NOT NULL DEFAULT TRUE CHECK (finance_locked = TRUE),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_grants_active_lookup
  ON support_grants (temple_id, assigned_exec_id, expires_at);
