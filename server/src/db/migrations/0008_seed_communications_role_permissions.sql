-- Migration 0008: Idempotent system-default 'Communications' role_permissions seed
-- Seeds the 6 missing tenant domain roles so comms_coordinator works via real DB rows
-- without hardcoded role bypasses, and gate_staff / volunteer / storekeeper fail closed.
--
-- Does NOT modify existing rows for temple_admin, accountant, counter_staff, priest,
-- devotee, or any 'Settings & RBAC' row (ACCOUNTANT_RBAC_CUT stays untouched).

INSERT INTO role_permissions (
  organization_id, temple_id, role_name, module, module_key,
  can_view, can_create, can_edit, can_delete, can_approve, can_export
)
VALUES
  (NULL, NULL, 'comms_coordinator',  'Communications', 'communications', TRUE,  TRUE,  TRUE,  FALSE, FALSE, FALSE),
  (NULL, NULL, 'event_lead',         'Communications', 'communications', TRUE,  FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'priest_coordinator', 'Communications', 'communications', TRUE,  FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'storekeeper',        'Communications', 'communications', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'gate_staff',         'Communications', 'communications', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE),
  (NULL, NULL, 'volunteer',          'Communications', 'communications', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE)
ON CONFLICT (role_name, module) WHERE organization_id IS NULL AND temple_id IS NULL DO NOTHING;
