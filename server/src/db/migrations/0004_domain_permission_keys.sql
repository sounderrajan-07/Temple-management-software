-- Migration 0004: Idempotent domain permission keys for Priest Roster, Inventory & Festivals
-- Moves roster and inventory routes off 'Settings & RBAC' / 'Overview'.
-- Does NOT modify 'Settings & RBAC' or accountant's hybrid cut (handled in Task 8).

INSERT INTO role_permissions (role_name, module, can_view, can_create, can_edit, can_delete, can_approve)
VALUES
  -- Priest Roster
  ('temple_admin',       'Priest Roster', TRUE,  TRUE,  TRUE,  FALSE, TRUE),
  ('priest_coordinator', 'Priest Roster', TRUE,  TRUE,  TRUE,  FALSE, TRUE),
  ('priest',             'Priest Roster', TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('accountant',         'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('counter_staff',      'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('storekeeper',        'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('event_lead',         'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('gate_staff',         'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('volunteer',          'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('comms_coordinator',  'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),
  ('devotee',            'Priest Roster', FALSE, FALSE, FALSE, FALSE, FALSE),

  -- Inventory
  ('temple_admin',       'Inventory',     TRUE,  TRUE,  TRUE,  FALSE, TRUE),
  ('storekeeper',        'Inventory',     TRUE,  TRUE,  TRUE,  FALSE, FALSE),
  ('event_lead',         'Inventory',     TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('accountant',         'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('counter_staff',      'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('priest_coordinator', 'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('priest',             'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('gate_staff',         'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('volunteer',          'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('comms_coordinator',  'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('devotee',            'Inventory',     FALSE, FALSE, FALSE, FALSE, FALSE),

  -- Festivals
  ('temple_admin',       'Festivals',     TRUE,  TRUE,  TRUE,  FALSE, TRUE),
  ('event_lead',         'Festivals',     TRUE,  TRUE,  TRUE,  FALSE, FALSE),
  ('priest_coordinator', 'Festivals',     TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('storekeeper',        'Festivals',     TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('gate_staff',         'Festivals',     TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('volunteer',          'Festivals',     TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('comms_coordinator',  'Festivals',     TRUE,  FALSE, FALSE, FALSE, FALSE),
  ('accountant',         'Festivals',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('counter_staff',      'Festivals',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('priest',             'Festivals',     FALSE, FALSE, FALSE, FALSE, FALSE),
  ('devotee',            'Festivals',     FALSE, FALSE, FALSE, FALSE, FALSE)
ON CONFLICT (role_name, module) DO NOTHING;
