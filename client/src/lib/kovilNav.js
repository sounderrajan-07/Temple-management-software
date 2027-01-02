/**
 * Single source of truth for the persistent navigation in the Kovil Seva
 * public/devotee shell (5 compact items: bottom bar <768px, 92px rail
 * 768–1023px, 220px rail >=1024px).
 *
 * All 5 navigation items point to dedicated Kovil Seva screens with strictly
 * disjoint matchPrefixes so every route highlights a single item and preserves
 * `?temple=slug` when a non-default temple is active.
 */
export const KOVIL_NAV_ITEMS = [
  { id: 'home', icon: 'home', labelKey: 'nav.home', to: '/website', matchPrefixes: ['/website', '/t'] },
  { id: 'sevas', icon: 'flame', labelKey: 'nav.sevas', to: '/sevas', matchPrefixes: ['/sevas', '/poojas', '/book', '/booking'] },
  { id: 'bookings', icon: 'ticket', labelKey: 'nav.bookings', to: '/bookings', matchPrefixes: ['/bookings'] },
  { id: 'donate', icon: 'heart', labelKey: 'nav.donate', to: '/donate', matchPrefixes: ['/donate'] },
  { id: 'profile', icon: 'user', labelKey: 'nav.profile', to: '/profile', matchPrefixes: ['/profile'] },
];

export function getKovilNavItems(slug, routePrefix = '/website') {
  const safePrefix = routePrefix === '/t' ? '/t' : '/website';
  const homeTo = slug ? `${safePrefix}/${encodeURIComponent(slug)}` : '/website';
  const templeQuery = slug && slug !== 'kapaleeshwarar' ? `?temple=${encodeURIComponent(slug)}` : '';
  return KOVIL_NAV_ITEMS.map((item) => {
    if (item.id === 'home') return { ...item, to: homeTo };
    return { ...item, to: `${item.to}${templeQuery}` };
  });
}
