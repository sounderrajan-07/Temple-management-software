-- Migration 0005: Tenant-scoped role_permissions (P1-6), 'website_mobile' module seed,
-- accountant hybrid cut, and expanded users_role_check.
--
-- Precedence rule for role_permissions lookups:
--   1. Temple override: temple_id = <req.templeId>
--   2. Org default:     organization_id = <temple.organization_id> AND temple_id IS NULL
--   3. System default:  organization_id IS NULL AND temple_id IS NULL

-- 1. Expand role_permissions columns (non-destructive)
ALTER TABLE role_permissions
  ADD COLUMN IF NOT EXISTS organization_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS temple_id INTEGER REFERENCES temples(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS module_key VARCHAR(64),
  ADD COLUMN IF NOT EXISTS can_export BOOLEAN NOT NULL DEFAULT FALSE;

-- Drop old global UNIQUE(role_name, module) constraint so per-tenant overrides can coexist
ALTER TABLE role_permissions
  DROP CONSTRAINT IF EXISTS role_permissions_role_name_module_key;

-- Partial unique indexes guarantee zero duplicates at each scope tier
CREATE UNIQUE INDEX IF NOT EXISTS uq_role_perms_system_default
  ON role_permissions (role_name, module)
  WHERE organization_id IS NULL AND temple_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_role_perms_org_default
  ON role_permissions (organization_id, role_name, module)
  WHERE organization_id IS NOT NULL AND temple_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_role_perms_temple_override
  ON role_permissions (temple_id, role_name, module)
  WHERE temple_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_role_perms_temple_role_module
  ON role_permissions (temple_id, role_name, module);

-- 2. Backfill module_key for existing display-name modules
UPDATE role_permissions SET module_key = CASE module
  WHEN 'Overview'          THEN 'overview'
  WHEN 'Devotees'          THEN 'devotees'
  WHEN 'Bookings'          THEN 'bookings'
  WHEN 'Poojas & Services' THEN 'services'
  WHEN 'Donations'         THEN 'donations'
  WHEN 'Finance Ledger'    THEN 'finance'
  WHEN 'Communications'    THEN 'communications'
  WHEN 'Settings & RBAC'   THEN 'settings_rbac'
  WHEN 'Priest Roster'     THEN 'priest_staff'
  WHEN 'Inventory'         THEN 'inventory'
  WHEN 'Festivals'         THEN 'festivals'
  WHEN 'Website & Mobile'  THEN 'website_mobile'
  ELSE module_key
END
WHERE module_key IS NULL;

-- 3. Idempotently seed 'website_mobile' ('Website & Mobile') system default rows
INSERT INTO role_permissions (
  organization_id, temple_id, role_name, module, module_key,
  can_view, can_create, can_edit, can_delete, can_approve, can_export
)
VALUES
  (NULL, NULL, 'temple_admin',       'Website & Mobile', 'website_mobile', TRUE,  TRUE,  TRUE,  FALSE, TRUE,  FALSE),
  (NULL, NULL, 'comms_coordinator',  'Website & Mobile', 'website_mobile', TRUE,  TRUE,  TRUE,  FALSE, FALSE, FALSE),
  (NULL, NULL, 'event_lead',         'Website & Mobile', 'website_mobile', TRUE,  FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'accountant',         'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'counter_staff',      'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'priest_coordinator', 'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'priest',             'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'storekeeper',        'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'gate_staff',         'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'volunteer',          'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'devotee',            'Website & Mobile', 'website_mobile', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE)
ON CONFLICT (role_name, module) WHERE organization_id IS NULL AND temple_id IS NULL DO NOTHING;

-- 4. Enforce accountant hybrid cut & export permissions on system defaults
UPDATE role_permissions
SET can_view = FALSE, can_create = FALSE, can_edit = FALSE,
    can_delete = FALSE, can_approve = FALSE, can_export = FALSE
WHERE organization_id IS NULL AND temple_id IS NULL
  AND role_name = 'accountant' AND module = 'Settings & RBAC';

UPDATE role_permissions
SET can_export = TRUE
WHERE organization_id IS NULL AND temple_id IS NULL
  AND role_name IN ('temple_admin', 'accountant')
  AND module IN ('Devotees', 'Bookings', 'Donations', 'Finance Ledger');

-- 5. Expand users_role_check safely (preserves all existing live roles + adds all 10 tenant roles)
-- Legacy platform aliases retained: platform_admin, read_only_auditor (inactive/hidden in V1 UI).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (
  role IN (
    'super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor',
    'temple_admin', 'accountant', 'counter_staff', 'priest_coordinator', 'priest',
    'storekeeper', 'event_lead', 'gate_staff', 'volunteer', 'comms_coordinator',
    'devotee'
  )
);
