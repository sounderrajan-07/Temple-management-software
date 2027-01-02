/**
 * Single source of truth for the persistent navigation in the Kovil Seva
 * public/devotee shell (5 compact items: bottom bar <768px, 92px rail
 * 768–1023px, 220px rail >=1024px).
 *
 * Slice UI-3 mapping: `home` and `sevas` point to live Kovil Seva screens;
 * unbuilt tabs (`bookings`, `donate`, `profile`) route to live /mobile views
 * using distinct query strings with empty matchPrefixes so no link 404s and
 * only a single nav item highlights at a time until UI-4 completes.
 */
export const KOVIL_NAV_ITEMS = [
  { id: 'home', icon: 'home', labelKey: 'nav.home', to: '/website', matchPrefixes: ['/website', '/t'] },
  { id: 'sevas', icon: 'flame', labelKey: 'nav.sevas', to: '/sevas', matchPrefixes: ['/sevas', '/poojas', '/book', '/booking'] },
  { id: 'bookings', icon: 'ticket', labelKey: 'nav.bookings', to: '/mobile?tab=pass', matchPrefixes: [] },
  { id: 'donate', icon: 'heart', labelKey: 'nav.donate', to: '/mobile?tab=donate', matchPrefixes: [] },
  { id: 'profile', icon: 'user', labelKey: 'nav.profile', to: '/mobile?tab=profile', matchPrefixes: [] },
];

export function getKovilNavItems(slug, routePrefix = '/website') {
  const safePrefix = routePrefix === '/t' ? '/t' : '/website';
  const homeTo = slug ? `${safePrefix}/${encodeURIComponent(slug)}` : '/website';
  const templeQuery = slug && slug !== 'kapaleeshwarar' ? `?temple=${encodeURIComponent(slug)}` : '';
  const sevasTo = `/sevas${templeQuery}`;
  return KOVIL_NAV_ITEMS.map((item) => {
    if (item.id === 'home') return { ...item, to: homeTo };
    if (item.id === 'sevas') return { ...item, to: sevasTo };
    return item;
  });
}
