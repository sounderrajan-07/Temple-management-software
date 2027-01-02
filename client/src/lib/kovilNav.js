/**
 * Single source of truth for the persistent left .app-sidebar navigation
 * in the Kovil Seva public/devotee shell (5 compact items, fits 72px phone rail
 * in both English and Tamil with overflow-wrap: anywhere).
 *
 * Final route paths are wired in Slices UI-2–UI-4.
 */
export const KOVIL_NAV_ITEMS = [
  { id: 'home', icon: 'home', labelKey: 'nav.home', to: '/website', matchPrefixes: ['/website', '/t/'] },
  { id: 'sevas', icon: 'flame', labelKey: 'nav.sevas', to: '/sevas', matchPrefixes: ['/sevas'] },
  { id: 'bookings', icon: 'ticket', labelKey: 'nav.bookings', to: '/bookings', matchPrefixes: ['/bookings', '/ticket'] },
  { id: 'donate', icon: 'heart', labelKey: 'nav.donate', to: '/donate', matchPrefixes: ['/donate'] },
  { id: 'profile', icon: 'user', labelKey: 'nav.profile', to: '/profile', matchPrefixes: ['/profile'] },
];

export function getKovilNavItems(slug) {
  const homeTo = slug ? `/website/${encodeURIComponent(slug)}` : '/website';
  return KOVIL_NAV_ITEMS.map((item) => (item.id === 'home' ? { ...item, to: homeTo } : item));
}
