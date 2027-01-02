import React from 'react';

/**
 * Custom 2.5D layered inline SVG icons for TempleOS sidebar navigation.
 * Each glyph declares up to four semantic layers (no gradient <defs> IDs):
 *   - fill: solid #ffb400 body revealed on hover (translucent) and active (opaque)
 *   - highlight: subtle top-left cream-gold bevel rim simulating gentle brass depth
 *   - stroke: crisp outer outline matching Kovil Seva Icon.jsx stroke geometry
 *   - cutout: active-only interior detail lines / holes using the sidebar cutout tone
 */
const PORTAL_ICON_DEFS = {
  // ---- Temple Admin: Daily ----
  dashboard: {
    fill: (
      <>
        <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="1.8" />
        <rect x="13.3" y="3.5" width="7.2" height="5.2" rx="1.6" />
        <rect x="13.3" y="11.3" width="7.2" height="9.2" rx="1.8" />
        <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="1.8" />
      </>
    ),
    highlight: (
      <>
        <path d="M5.2 5.2h3.6M15 5.2h3.5M15 13h3.5M5.2 15h3.6" />
      </>
    ),
    stroke: (
      <>
        <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="1.8" />
        <rect x="13.3" y="3.5" width="7.2" height="5.2" rx="1.6" />
        <rect x="13.3" y="11.3" width="7.2" height="9.2" rx="1.8" />
        <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="1.8" />
      </>
    ),
  },

  point_of_sale: {
    // Counter booking ticket / receipt slip with notched sides
    fill: (
      <path d="M5.5 4.2A1.7 1.7 0 0 1 7.2 2.5h9.6a1.7 1.7 0 0 1 1.7 1.7v17.1l-2.3-1.4-2.1 1.4-2.1-1.4-2.1 1.4-2.1-1.4-2.3 1.4Z" />
    ),
    highlight: (
      <path d="M7.5 4.8h9" />
    ),
    cutout: (
      <>
        <path d="M8.5 8.5h7M8.5 12h4.8" />
        <path d="M8.5 15.6h7" strokeDasharray="1.8 2" />
      </>
    ),
    stroke: (
      <>
        <path d="M5.5 4.2A1.7 1.7 0 0 1 7.2 2.5h9.6a1.7 1.7 0 0 1 1.7 1.7v17.1l-2.3-1.4-2.1 1.4-2.1-1.4-2.1 1.4-2.1-1.4-2.3 1.4Z" />
        <path d="M8.5 8.5h7M8.5 12h4.8" />
        <path d="M8.5 15.6h7" strokeDasharray="1.8 2" />
      </>
    ),
  },

  calendar_month: {
    // Calendar tablet with temple-arched crown header
    fill: (
      <>
        <path d="M4 9.5V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v1.5Z" />
        <rect x="4" y="9.5" width="16" height="10.8" rx="2" />
      </>
    ),
    highlight: (
      <path d="M6.8 6.8h10.4" />
    ),
    cutout: (
      <>
        <path d="M4 10h16" />
        <path d="M8.5 13.8h.1M12 13.8h.1M15.5 13.8h.1M8.5 17h.1M12 17h.1" strokeWidth="2.2" />
      </>
    ),
    stroke: (
      <>
        <path d="M4 8.5A3 3 0 0 1 7 5.5h10a3 3 0 0 1 3 3v9.3a2.7 2.7 0 0 1-2.7 2.7H6.7A2.7 2.7 0 0 1 4 17.8Z" />
        <path d="M4 10h16M8.3 3.2v3.3M15.7 3.2v3.3" />
        <path d="M8.5 13.8h.1M12 13.8h.1M15.5 13.8h.1M8.5 17h.1M12 17h.1" strokeWidth="2.1" />
      </>
    ),
  },

  // ---- Temple Admin: Manage ----
  diversity_3: {
    // Two clean devotee / sacred family silhouettes
    fill: (
      <>
        <circle cx="9.2" cy="8.2" r="3.1" />
        <path d="M3.3 19.6c.8-3.4 3-5.2 5.9-5.2s5.1 1.8 5.9 5.2Z" />
        <circle cx="16.4" cy="9.4" r="2.3" />
        <path d="M14.7 15.1c2.4.3 4.5 1.7 5.3 4.5h-4.6" />
      </>
    ),
    highlight: (
      <path d="M7.6 6.3a2.2 2.2 0 0 1 3.1-.1M5.6 17.1c1-1.3 2.2-1.8 3.6-1.8" />
    ),
    stroke: (
      <>
        <circle cx="9.2" cy="8.2" r="3.1" />
        <path d="M3.3 19.6c.8-3.4 3-5.2 5.9-5.2s5.1 1.8 5.9 5.2Z" />
        <circle cx="16.4" cy="9.4" r="2.3" />
        <path d="M15.2 14.9c2.4.2 4.3 1.7 5.1 4.7" />
      </>
    ),
  },

  local_fire_department: {
    // Traditional South Indian vilakku / deepam oil lamp with sculpted flame
    fill: (
      <>
        <path d="M12 2.6c1.6 2 2.5 3.6 2.5 5a2.5 2.5 0 0 1-5 0c0-1.4.9-3 2.5-5Z" />
        <path d="M4.2 12.6c0 3 3.5 5.1 7.8 5.1s7.8-2.1 7.8-5.1c-2.6.8-5.2 1.2-7.8 1.2s-5.2-.4-7.8-1.2Z" />
      </>
    ),
    highlight: (
      <>
        <path d="M11 6.7c.1-1 .4-1.8 1-2.5" />
        <path d="M7.2 14.6c1.4.6 3.1.9 4.8.9" />
      </>
    ),
    cutout: (
      <path d="M7.4 14.8c1.5.6 3.1.9 4.6.9" />
    ),
    stroke: (
      <>
        <path d="M12 2.6c1.6 2 2.5 3.6 2.5 5a2.5 2.5 0 0 1-5 0c0-1.4.9-3 2.5-5Z" />
        <path d="M4.2 12.6c0 3 3.5 5.1 7.8 5.1s7.8-2.1 7.8-5.1c-2.6.8-5.2 1.2-7.8 1.2s-5.2-.4-7.8-1.2Z" />
        <path d="M12 17.7V20.5M8.2 20.5h7.6" />
      </>
    ),
  },

  celebration: {
    // Temple festival brass bell with ornate handle & clapper
    fill: (
      <path d="M12 5.4c3.3 0 5.6 2.7 5.6 6.2v3.6l1.9 2.3H4.5l1.9-2.3v-3.6c0-3.5 2.3-6.2 5.6-6.2Z" />
    ),
    highlight: (
      <path d="M8.7 11.4c0-2.1 1-3.7 2.6-4.2" />
    ),
    cutout: (
      <path d="M6.6 14.9h10.8" />
    ),
    stroke: (
      <>
        <circle cx="12" cy="3.8" r="1.4" />
        <path d="M12 5.4c3.3 0 5.6 2.7 5.6 6.2v3.6l1.9 2.3H4.5l1.9-2.3v-3.6c0-3.5 2.3-6.2 5.6-6.2Z" />
        <path d="M10.1 17.8a2 2 0 0 0 3.8 0" />
        <path d="M6.2 15h11.6" />
      </>
    ),
  },

  badge: {
    // Priest / Staff ID badge with subtle sacred vibhuti/tilak crest
    fill: (
      <rect x="4.2" y="5.5" width="15.6" height="14.5" rx="2.3" />
    ),
    highlight: (
      <path d="M6.6 7.6h10.8" />
    ),
    cutout: (
      <>
        <circle className="portal-icon-cutout-fill" cx="12" cy="11" r="2.1" />
        <path d="M8.2 16.8c.9-1.7 2.2-2.5 3.8-2.5s2.9.8 3.8 2.5" />
      </>
    ),
    stroke: (
      <>
        <path d="M9.6 5.5V4a1.5 1.5 0 0 1 1.5-1.5h1.8A1.5 1.5 0 0 1 14.4 4v1.5" />
        <rect x="4.2" y="5.5" width="15.6" height="14.5" rx="2.3" />
        <circle cx="12" cy="11.2" r="2.2" />
        <path d="M8 16.9c.8-1.8 2.2-2.7 4-2.7s3.2.9 4 2.7" />
        <path d="M11 9.5h2" />
      </>
    ),
  },

  restaurant: {
    // Annadhanam steaming brass offering bowl / vessel
    fill: (
      <path d="M3.8 12.2h16.4a8.2 8.2 0 0 1-16.4 0Z" />
    ),
    highlight: (
      <path d="M6.5 14.2a5.8 5.8 0 0 0 4.2 3.2" />
    ),
    cutout: (
      <path d="M6.8 14.2a5.8 5.8 0 0 0 4 3.1" />
    ),
    stroke: (
      <>
        <path d="M3.8 12.2h16.4a8.2 8.2 0 0 1-16.4 0Z" />
        <path d="M7.5 20.6h9" />
        <path d="M8.6 8.8c0-1.2 1-1.7 1-2.9M12 8.5c0-1.3 1-2 1-3.4M15.4 8.8c0-1.2 1-1.7 1-2.9" />
      </>
    ),
  },

  inventory_2: {
    // Carved temple chest / brass vessel storage box
    fill: (
      <>
        <path d="M4.2 9.4A3.8 3.8 0 0 1 8 5.6h8a3.8 3.8 0 0 1 3.8 3.8v.6H4.2Z" />
        <rect x="4.2" y="10" width="15.6" height="9.4" rx="1.6" />
      </>
    ),
    highlight: (
      <path d="M7.2 7.5h9.6" />
    ),
    cutout: (
      <>
        <path d="M4.2 10.7h15.6" />
        <path d="M9.6 10.7v2.9a1 1 0 0 0 1 1h2.8a1 1 0 0 0 1-1v-2.9" />
        <path d="M8 5.6v4.7M16 5.6v4.7" />
      </>
    ),
    stroke: (
      <>
        <path d="M4.2 9.4A3.8 3.8 0 0 1 8 5.6h8a3.8 3.8 0 0 1 3.8 3.8v8.4a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6Z" />
        <path d="M4.2 10.6h15.6" />
        <path d="M9.6 10.6v3a1 1 0 0 0 1 1h2.8a1 1 0 0 0 1-1v-3" />
        <path d="M8 5.6v4.8M16 5.6v4.8" />
      </>
    ),
  },

  // ---- Temple Admin: Finance ----
  volunteer_activism: {
    // Temple Hundi / brass offering pot with dropping coin
    fill: (
      <>
        <circle cx="12" cy="5.2" r="2.2" />
        <path d="M7.5 11.4c-1.8 1.5-2.7 3.5-2.4 5.5.4 2.4 2.8 3.8 6.9 3.8s6.5-1.4 6.9-3.8c.3-2-.6-4-2.4-5.5l.6-1.6H6.9Z" />
      </>
    ),
    highlight: (
      <path d="M7.8 14.3a4.6 4.6 0 0 0 2.5 4" />
    ),
    cutout: (
      <path d="M9.2 12.6h5.6" />
    ),
    stroke: (
      <>
        <circle cx="12" cy="5.2" r="2.2" />
        <path d="M12 7.5v1.6" />
        <path d="M7.5 11.4c-1.8 1.5-2.7 3.5-2.4 5.5.4 2.4 2.8 3.8 6.9 3.8s6.5-1.4 6.9-3.8c.3-2-.6-4-2.4-5.5l.6-1.6H6.9Z" />
        <path d="M9.2 12.6h5.6" />
      </>
    ),
  },

  account_balance_wallet: {
    // Bound ledger book / temple account register
    fill: (
      <path d="M5.2 4.8A2 2 0 0 1 7.2 2.8h10.8a1 1 0 0 1 1 1v16.4a1 1 0 0 1-1 1H7.2a2 2 0 0 1-2-2Z" />
    ),
    highlight: (
      <path d="M7.8 5h8.6" />
    ),
    cutout: (
      <>
        <path d="M8.4 3.4v17.2" />
        <path d="M11.6 8.2h4.4M11.6 11h4.4" />
      </>
    ),
    stroke: (
      <>
        <path d="M5.2 4.8A2 2 0 0 1 7.2 2.8h10.8a1 1 0 0 1 1 1v16.4a1 1 0 0 1-1 1H7.2a2 2 0 0 1-2-2Z" />
        <path d="M8.4 2.8v18.4" />
        <path d="M11.6 8.2h4.4M11.6 11h4.4M11.6 8.2c2.1 0 2.6 2.8.6 3l2.6 3" />
      </>
    ),
  },

  monitoring: {
    // Clean analytics scroll / ascending bar chart
    fill: (
      <>
        <rect x="4.5" y="13.2" width="3.5" height="6.8" rx="1" />
        <rect x="10.2" y="9.4" width="3.5" height="10.6" rx="1" />
        <rect x="16" y="5.6" width="3.5" height="14.4" rx="1" />
      </>
    ),
    highlight: (
      <path d="M5.6 14.8v3M11.3 11v6.2M17.1 7.2v9" />
    ),
    stroke: (
      <>
        <path d="M3 20h18" />
        <rect x="4.5" y="13.2" width="3.5" height="6.8" rx="1" />
        <rect x="10.2" y="9.4" width="3.5" height="10.6" rx="1" />
        <rect x="16" y="5.6" width="3.5" height="14.4" rx="1" />
        <path d="m5 9.8 5.2-3.4 4 1.6 4.6-4.2" />
      </>
    ),
  },

  // ---- Temple Admin: Communicate ----
  forum: {
    // Dual temple announcement / message bubbles
    fill: (
      <>
        <path d="M10.5 12.7a2 2 0 0 1 2-2h6.6a2 2 0 0 1 2 2v4.8a2 2 0 0 1-2 2h-.3v2.1l-2.9-2.1h-3.4a2 2 0 0 1-2-2Z" />
        <path d="M3.5 6.8A2.3 2.3 0 0 1 5.8 4.5h9a2.3 2.3 0 0 1 2.3 2.3v5.4a2.3 2.3 0 0 1-2.3 2.3H9l-3.6 2.9v-2.9H5.8a2.3 2.3 0 0 1-2.3-2.3Z" />
      </>
    ),
    highlight: (
      <path d="M5.8 6.4h8.6" />
    ),
    cutout: (
      <path d="M17 11.1a2.3 2.3 0 0 1-2.3 2.3h-5.1" />
    ),
    stroke: (
      <>
        <path d="M3.5 6.8A2.3 2.3 0 0 1 5.8 4.5h9a2.3 2.3 0 0 1 2.3 2.3v5.4a2.3 2.3 0 0 1-2.3 2.3H9l-3.6 2.9v-2.9H5.8a2.3 2.3 0 0 1-2.3-2.3Z" />
        <path d="M10.5 16.5v1a2 2 0 0 0 2 2h3.4l2.9 2.1v-2.1h.3a2 2 0 0 0 2-2v-4.8a2 2 0 0 0-2-2h-.5" />
      </>
    ),
  },

  language: {
    // Public Website: browser window framing mini temple gopuram silhouette
    fill: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M8.4 19.8v-4.2l1.2-2.2 2.4-2.8 2.4 2.8 1.2 2.2v4.2Z" />
      </>
    ),
    highlight: (
      <path d="M5.5 6h13" />
    ),
    cutout: (
      <>
        <path d="M3.2 8.2h17.6" />
        <path d="M8.7 19.4v-3.1l1.2-2.1 2.1-2.5 2.1 2.5 1.2 2.1v3.1" />
        <path d="M10.5 14.5h3M12 10.8v1" />
      </>
    ),
    stroke: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M3 8.2h18" />
        <path d="M8.6 19.8v-3.5l1.2-2 2.2-2.6 2.2 2.6 1.2 2v3.5" />
        <path d="M10.4 14.3h3.2M12 10.6v1.1" />
      </>
    ),
  },

  support_agent: {
    // Clean support headset
    fill: (
      <>
        <rect x="3.5" y="11.5" width="3.5" height="6" rx="1.6" />
        <rect x="17" y="11.5" width="3.5" height="6" rx="1.6" />
      </>
    ),
    highlight: (
      <path d="M6.6 10.2A5.8 5.8 0 0 1 12 5" />
    ),
    stroke: (
      <>
        <path d="M4.8 12.2v-.8a7.2 7.2 0 0 1 14.4 0v.8" />
        <rect x="3.5" y="11.5" width="3.5" height="6" rx="1.6" />
        <rect x="17" y="11.5" width="3.5" height="6" rx="1.6" />
        <path d="M19 17.5a3.5 3.5 0 0 1-3.5 3H13" />
        <circle cx="12" cy="20.5" r="1" />
      </>
    ),
  },

  // ---- Temple Admin & Super Admin: Settings / RBAC ----
  admin_panel_settings: {
    // Shield with keyhole / lock
    fill: (
      <path d="M12 2.9 4.5 5.9v5.6c0 4.8 3.2 8.2 7.5 9.6 4.3-1.4 7.5-4.8 7.5-9.6V5.9Z" />
    ),
    highlight: (
      <path d="M6.8 7.3 12 5.2" />
    ),
    cutout: (
      <>
        <circle className="portal-icon-cutout-fill" cx="12" cy="10.8" r="1.55" />
        <path d="M12 12.6v2.9" />
      </>
    ),
    stroke: (
      <>
        <path d="M12 2.9 4.5 5.9v5.6c0 4.8 3.2 8.2 7.5 9.6 4.3-1.4 7.5-4.8 7.5-9.6V5.9Z" />
        <circle cx="12" cy="10.8" r="1.7" />
        <path d="M12 12.5v3" />
      </>
    ),
  },

  settings: {
    // Single crisp gear
    fill: (
      <path d="M19.2 14.5a1.5 1.5 0 0 0 .3 1.6l.1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.5 1.5 0 0 0-1.6-.3 1.5 1.5 0 0 0-.9 1.4v.2a1.8 1.8 0 1 1-3.6 0v-.1a1.5 1.5 0 0 0-1-1.4 1.5 1.5 0 0 0-1.6.3l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.5 1.5 0 0 0 .3-1.6 1.5 1.5 0 0 0-1.4-.9h-.2a1.8 1.8 0 1 1 0-3.6h.1a1.5 1.5 0 0 0 1.4-1 1.5 1.5 0 0 0-.3-1.6l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.5 1.5 0 0 0 1.6.3h.1a1.5 1.5 0 0 0 .9-1.4v-.2a1.8 1.8 0 1 1 3.6 0v.1a1.5 1.5 0 0 0 .9 1.4 1.5 1.5 0 0 0 1.6-.3l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.5 1.5 0 0 0-.3 1.6v.1a1.5 1.5 0 0 0 1.4.9h.2a1.8 1.8 0 1 1 0 3.6h-.1a1.5 1.5 0 0 0-1.4.9Z" />
    ),
    highlight: (
      <path d="M9.6 9.5a3.4 3.4 0 0 1 4.6-.2" />
    ),
    cutout: (
      <circle className="portal-icon-cutout-fill" cx="12" cy="12" r="3.1" />
    ),
    stroke: (
      <>
        <path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z" />
        <path d="M19.2 14.5a1.5 1.5 0 0 0 .3 1.6l.1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.5 1.5 0 0 0-1.6-.3 1.5 1.5 0 0 0-.9 1.4v.2a1.8 1.8 0 1 1-3.6 0v-.1a1.5 1.5 0 0 0-1-1.4 1.5 1.5 0 0 0-1.6.3l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.5 1.5 0 0 0 .3-1.6 1.5 1.5 0 0 0-1.4-.9h-.2a1.8 1.8 0 1 1 0-3.6h.1a1.5 1.5 0 0 0 1.4-1 1.5 1.5 0 0 0-.3-1.6l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.5 1.5 0 0 0 1.6.3h.1a1.5 1.5 0 0 0 .9-1.4v-.2a1.8 1.8 0 1 1 3.6 0v.1a1.5 1.5 0 0 0 .9 1.4 1.5 1.5 0 0 0 1.6-.3l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.5 1.5 0 0 0-.3 1.6v.1a1.5 1.5 0 0 0 1.4.9h.2a1.8 1.8 0 1 1 0 3.6h-.1a1.5 1.5 0 0 0-1.4.9Z" />
      </>
    ),
  },

  // ---- Super Admin & Logo Crest ----
  temple_hindu: {
    // Grand South Indian Gopuram silhouette
    fill: (
      <path d="M5.5 20.5v-5.6h1.3v-3.2h1.6V8.6h1.5V6h4.2v2.6h1.5v3.1h1.6v3.2h1.3v5.6Z" />
    ),
    highlight: (
      <path d="M10.4 4.8h3.2M8.8 10.2h6.4M7.2 13.4h9.6" />
    ),
    cutout: (
      <>
        <path d="M6.8 14.9h10.4M8.4 11.7h7.2M9.9 8.6h4.2" />
        <path d="M10.2 20.4v-3a1.8 1.8 0 0 1 3.6 0v3" />
      </>
    ),
    stroke: (
      <>
        <path d="M3.5 20.5h17" />
        <path d="M5.5 20.5v-5.6h1.3v-3.2h1.6V8.6h1.5V6h4.2v2.6h1.5v3.1h1.6v3.2h1.3v5.6" />
        <path d="M12 3.2V6M6.8 14.9h10.4M8.4 11.7h7.2M9.9 8.6h4.2" />
        <path d="M10.2 20.5v-3.1a1.8 1.8 0 0 1 3.6 0v3.1" />
      </>
    ),
  },

  verified: {
    // Temple verification seal / scalloped rosette with check
    fill: (
      <path d="m12 2.8 2.4 1.6 2.9.2 1 2.7 2.2 1.8-.9 2.7.9 2.7-2.2 1.8-1 2.7-2.9.2L12 21.2l-2.4-1.6-2.9-.2-1-2.7-2.2-1.8.9-2.7-.9-2.7 2.2-1.8 1-2.7 2.9-.2Z" />
    ),
    highlight: (
      <path d="M8.5 7.4a6 6 0 0 1 6.4-.4" />
    ),
    cutout: (
      <path d="m8.8 12.1 2.2 2.2 4.3-4.6" />
    ),
    stroke: (
      <>
        <path d="m12 2.8 2.4 1.6 2.9.2 1 2.7 2.2 1.8-.9 2.7.9 2.7-2.2 1.8-1 2.7-2.9.2L12 21.2l-2.4-1.6-2.9-.2-1-2.7-2.2-1.8.9-2.7-.9-2.7 2.2-1.8 1-2.7 2.9-.2Z" />
        <path d="m8.8 12.1 2.2 2.2 4.3-4.6" />
      </>
    ),
  },

  workspace_premium: {
    // Tiered temple crown / plan medal with ribbons
    fill: (
      <circle cx="12" cy="9.5" r="5.8" />
    ),
    highlight: (
      <path d="M8.7 7.1a4.1 4.1 0 0 1 5.8-.3" />
    ),
    cutout: (
      <path d="m9.4 9.7 1.2-2.4 1.4 1.8 1.4-1.8 1.2 2.4Z" />
    ),
    stroke: (
      <>
        <circle cx="12" cy="9.5" r="5.8" />
        <path d="m9.4 9.7 1.2-2.4 1.4 1.8 1.4-1.8 1.2 2.4Z" />
        <path d="m8.5 14.3-1.2 6.8 4.7-2.4 4.7 2.4-1.2-6.8" />
      </>
    ),
  },

  credit_score: {
    // Subscription card with renewal cycle check
    fill: (
      <rect x="3" y="5.5" width="18" height="12.5" rx="2.4" />
    ),
    highlight: (
      <path d="M5.5 7.4h13" />
    ),
    cutout: (
      <>
        <path d="M3.3 10h17.4" />
        <path d="M7 14h3.5" />
        <path d="m14 14.4 1.5 1.5 3-3.1" />
      </>
    ),
    stroke: (
      <>
        <rect x="3" y="5.5" width="18" height="12.5" rx="2.4" />
        <path d="M3 10h18" />
        <path d="M7 14h3.5" />
        <path d="m14 14.4 1.5 1.5 3-3.1" />
      </>
    ),
  },

  manage_accounts: {
    // Platform user silhouette with small key/gear dot
    fill: (
      <>
        <circle cx="10" cy="8.2" r="3.4" />
        <path d="M3.6 19.6c.9-3.6 3.3-5.4 6.4-5.4 1.8 0 3.3.5 4.4 1.6" />
        <circle cx="17.8" cy="17.2" r="2.2" />
      </>
    ),
    highlight: (
      <path d="M8.4 6.4a2.2 2.2 0 0 1 3 0" />
    ),
    cutout: (
      <circle className="portal-icon-cutout-fill" cx="17.8" cy="17.2" r="1" />
    ),
    stroke: (
      <>
        <circle cx="10" cy="8.2" r="3.4" />
        <path d="M3.6 19.6c.9-3.6 3.3-5.4 6.4-5.4 1.4 0 2.7.3 3.7 1" />
        <circle cx="17.8" cy="17.2" r="2.2" />
        <path d="M17.8 13.7v1.1M17.8 19.6v1.1M14.3 17.2h1.1M20.2 17.2h1.1" />
      </>
    ),
  },

  confirmation_number: {
    // Support ticket stub with perforated divider
    fill: (
      <path d="M3.5 7.8a1.8 1.8 0 0 1 1.8-1.8h13.4a1.8 1.8 0 0 1 1.8 1.8v2.1a2.1 2.1 0 0 0 0 4.2v2.1a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8v-2.1a2.1 2.1 0 0 0 0-4.2Z" />
    ),
    highlight: (
      <path d="M6.2 7.8h11.6" />
    ),
    cutout: (
      <path d="M9.6 6.4v11.2" strokeDasharray="2 2.2" />
    ),
    stroke: (
      <>
        <path d="M3.5 7.8a1.8 1.8 0 0 1 1.8-1.8h13.4a1.8 1.8 0 0 1 1.8 1.8v2.1a2.1 2.1 0 0 0 0 4.2v2.1a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8v-2.1a2.1 2.1 0 0 0 0-4.2Z" />
        <path d="M9.6 6.4v11.2" strokeDasharray="2 2.2" />
      </>
    ),
  },

  fact_check: {
    // Immutable audit log scroll / checklist
    fill: (
      <rect x="4.5" y="3.5" width="15" height="17" rx="2.2" />
    ),
    highlight: (
      <path d="M7 5.6h10" />
    ),
    cutout: (
      <>
        <path d="m8 9 1.2 1.2L11.4 8M13.5 9.2h3" />
        <path d="m8 13.8 1.2 1.2 2.2-2.2M13.5 14h3" />
        <path d="M8 17.6h8.5" />
      </>
    ),
    stroke: (
      <>
        <rect x="4.5" y="3.5" width="15" height="17" rx="2.2" />
        <path d="m8 9 1.2 1.2L11.4 8M13.5 9.2h3" />
        <path d="m8 13.8 1.2 1.2 2.2-2.2M13.5 14h3" />
        <path d="M8 17.6h8.5" />
      </>
    ),
  },

  // ---- Portal Switcher Controls ----
  portal_switch: {
    // Distinct opposing swap arrows for collapsed bottom switcher (no duplicate gear!)
    fill: (
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
    ),
    highlight: (
      <path d="M6.8 6.4h10.4" />
    ),
    cutout: (
      <>
        <path d="M7.2 9.4h9.6l-2.7-2.7" />
        <path d="M16.8 14.6H7.2l2.7 2.7" />
      </>
    ),
    stroke: (
      <>
        <path d="M7.2 9.4h9.6l-2.7-2.7" />
        <path d="M16.8 14.6H7.2l2.7 2.7" />
      </>
    ),
  },

  shield_person: {
    fill: (
      <path d="M12 2.9 4.5 5.9v5.6c0 4.8 3.2 8.2 7.5 9.6 4.3-1.4 7.5-4.8 7.5-9.6V5.9Z" />
    ),
    highlight: (
      <path d="M6.8 7.3 12 5.2" />
    ),
    cutout: (
      <>
        <circle className="portal-icon-cutout-fill" cx="12" cy="10" r="2" />
        <path d="M8.5 15.8c.7-1.6 2-2.4 3.5-2.4s2.8.8 3.5 2.4" />
      </>
    ),
    stroke: (
      <>
        <path d="M12 2.9 4.5 5.9v5.6c0 4.8 3.2 8.2 7.5 9.6 4.3-1.4 7.5-4.8 7.5-9.6V5.9Z" />
        <circle cx="12" cy="10" r="2.1" />
        <path d="M8.5 15.8c.7-1.6 2-2.4 3.5-2.4s2.8.8 3.5 2.4" />
      </>
    ),
  },

  public: {
    fill: (
      <circle cx="12" cy="12" r="8.6" />
    ),
    highlight: (
      <path d="M6.8 7.6a6.8 6.8 0 0 1 7.6-1.4" />
    ),
    cutout: (
      <>
        <path d="M3.6 12h16.8" />
        <ellipse cx="12" cy="12" rx="3.9" ry="8.6" />
      </>
    ),
    stroke: (
      <>
        <circle cx="12" cy="12" r="8.6" />
        <path d="M3.6 12h16.8" />
        <ellipse cx="12" cy="12" rx="3.9" ry="8.6" />
      </>
    ),
  },

  smartphone: {
    fill: (
      <rect x="6.5" y="2.8" width="11" height="18.4" rx="2.3" />
    ),
    highlight: (
      <path d="M8.8 5h6.4" />
    ),
    cutout: (
      <>
        <path d="M10.4 17.8h3.2" />
        <path d="M10.2 5.8h3.6" />
      </>
    ),
    stroke: (
      <>
        <rect x="6.5" y="2.8" width="11" height="18.4" rx="2.3" />
        <path d="M10.4 17.8h3.2M10.2 5.8h3.6" />
      </>
    ),
  },
};

export default function PortalNavIcon({
  name,
  active = false,
  size = 20,
  className = '',
  ...rest
}) {
  const def = PORTAL_ICON_DEFS[name] || PORTAL_ICON_DEFS.dashboard;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon={name}
      data-active={active ? 'true' : 'false'}
      className={`portal-nav-icon shrink-0 ${active ? 'is-active' : ''} ${className}`.trim()}
      {...rest}
    >
      <g className="portal-icon-fill" stroke="none">
        {def.fill}
      </g>
      <g className="portal-icon-highlight" fill="none" strokeWidth={1.15}>
        {def.highlight}
      </g>
      <g className="portal-icon-stroke" fill="none" strokeWidth={active ? 1.85 : 1.65}>
        {def.stroke}
      </g>
      {def.cutout && (
        <g className="portal-icon-cutout" fill="none" strokeWidth={1.45}>
          {def.cutout}
        </g>
      )}
    </svg>
  );
}
