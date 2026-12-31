-- Migration 0001: Organizations table & nullable temples.organization_id (EXPAND step)
--
-- Non-destructive expand step aligned with DATABASE.md:
-- - Keeps existing integer PK on `temples.id` so /super/temples/:id and all existing FKs stay intact.
-- - Adds `organizations` with compatible INTEGER PK for now.
--
-- Follow-up plan for prefixed ULID `TEXT COLLATE "C"` PKs (org_, tmp_, usr_, ...):
--   1. Expand: Add `public_id TEXT COLLATE "C" UNIQUE` (or shadow ULID columns) alongside integer PKs.
--   2. Dual-write & backfill: Generate `<prefix>_<26-char-ULID>` in app layer and backfill existing rows.
--   3. Switch reads/API: Expose prefixed ULIDs externally in `/api/v1/*` while resolving legacy integer IDs.
--   4. Contract (Wave 2+): Only after zero legacy callers remain, migrate FKs/PKs in isolated maintenance window.

CREATE TABLE IF NOT EXISTS organizations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  legal_name VARCHAR(200),
  gst_number VARCHAR(32),
  status VARCHAR(30) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep nullable in this expand step; NOT NULL will be enforced in a later contract step.
ALTER TABLE temples
  ADD COLUMN IF NOT EXISTS organization_id INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_schema = 'public'
      AND table_name = 'temples'
      AND constraint_name = 'fk_temples_organization_id'
  ) THEN
    ALTER TABLE temples
      ADD CONSTRAINT fk_temples_organization_id
      FOREIGN KEY (organization_id) REFERENCES organizations(id)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_temples_organization_id
  ON temples(organization_id);

-- Idempotent backfill: ensure existing temples link to an organization without overwriting any already set.
DO $$
DECLARE
  default_org_id INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM temples WHERE organization_id IS NULL) THEN
    SELECT id INTO default_org_id
    FROM organizations
    WHERE name = 'Default Temple Trust'
    ORDER BY id ASC
    LIMIT 1;

    IF default_org_id IS NULL THEN
      INSERT INTO organizations (name, legal_name, status)
      VALUES ('Default Temple Trust', 'Default Temple Trust (Backfilled)', 'active')
      RETURNING id INTO default_org_id;
    END IF;

    UPDATE temples
    SET organization_id = default_org_id
    WHERE organization_id IS NULL;
  END IF;
END $$;
