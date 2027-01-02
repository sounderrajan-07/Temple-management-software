/**
 * Single source of truth for the persistent navigation in the Kovil Seva
 * public/devotee shell (5 compact items: bottom bar <768px, 92px rail
 * 768–1023px, 220px rail >=1024px).
 *
 * Temporary Slice UI-2 zero-404 mapping: unbuilt tabs route to live /mobile
 * views using distinct query strings so no link 404s and no duplicate active
 * highlights fire while UI-3 / UI-4 routes are pending.
 */
export const KOVIL_NAV_ITEMS = [
  { id: 'home', icon: 'home', labelKey: 'nav.home', to: '/website', matchPrefixes: ['/website', '/t'] },
  { id: 'sevas', icon: 'flame', labelKey: 'nav.sevas', to: '/mobile?tab=book', matchPrefixes: [] },
  { id: 'bookings', icon: 'ticket', labelKey: 'nav.bookings', to: '/mobile?tab=pass', matchPrefixes: [] },
  { id: 'donate', icon: 'heart', labelKey: 'nav.donate', to: '/mobile?tab=donate', matchPrefixes: [] },
  { id: 'profile', icon: 'user', labelKey: 'nav.profile', to: '/mobile?tab=profile', matchPrefixes: [] },
];

export function getKovilNavItems(slug, routePrefix = '/website') {
  const safePrefix = routePrefix === '/t' ? '/t' : '/website';
  const homeTo = slug ? `${safePrefix}/${encodeURIComponent(slug)}` : '/website';
  return KOVIL_NAV_ITEMS.map((item) => (item.id === 'home' ? { ...item, to: homeTo } : item));
}
