import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { useDensity } from '../context/DensityContext';
import { useKovilTheme } from '../context/KovilThemeContext';
import { api } from '../api';
import { SupportGrantBanner } from './ui';
import PortalNavIcon from './kovil/PortalIcons';

const TEMPLE_ADMIN_NAV = [
  { to: '/admin/overview', icon: 'dashboard', label: 'Overview', labelKey: 'nav.overview', group: 'daily', moduleKey: null },
  { to: '/admin/counter', icon: 'point_of_sale', label: 'Counter Booking', labelKey: 'nav.counter_pos', group: 'daily', moduleKey: 'counter' },
  { to: '/admin/bookings', icon: 'calendar_month', label: 'Booking Calendar', labelKey: 'nav.bookings', group: 'daily', moduleKey: 'bookings' },
  { to: '/admin/devotees', icon: 'diversity_3', label: 'Devotees', labelKey: 'nav.devotees', group: 'manage', moduleKey: 'devotees' },
  { to: '/admin/services', icon: 'local_fire_department', label: 'Poojas & Services', labelKey: 'nav.poojas_services', group: 'manage', moduleKey: 'services' },
  { to: '/admin/festivals', icon: 'celebration', label: 'Festivals & Events', labelKey: 'nav.festivals', group: 'manage', moduleKey: 'festivals' },
  { to: '/admin/priests-staff', icon: 'badge', label: 'Priests & Staff', labelKey: 'nav.priests_staff', group: 'manage', moduleKey: 'priest_staff' },
  { to: '/admin/annadhanam', icon: 'restaurant', label: 'Annadhanam', labelKey: 'nav.annadhanam', group: 'manage', moduleKey: 'annadhanam' },
  { to: '/admin/inventory', icon: 'inventory_2', label: 'Inventory & Assets', labelKey: 'nav.inventory', group: 'manage', moduleKey: 'inventory' },
  { to: '/admin/donations', icon: 'volunteer_activism', label: 'Donations', labelKey: 'nav.donations', group: 'finance', moduleKey: 'donations', permModule: 'Donations' },
  { to: '/admin/finance', icon: 'account_balance_wallet', label: 'Finance & Ledger', labelKey: 'nav.finance_ledger', group: 'finance', moduleKey: 'finance', permModule: 'Finance Ledger' },
  { to: '/admin/communications', icon: 'forum', label: 'Communication Hub', labelKey: 'nav.communications', group: 'communicate', moduleKey: 'communications', permModule: 'Communications' },
  { to: '/admin/website-manage', icon: 'language', label: 'Public Website', labelKey: 'nav.website_mobile', group: 'communicate', moduleKey: 'website' },
  { to: '/admin/reports', icon: 'monitoring', label: 'Reports Centre', labelKey: 'nav.reports', group: 'finance', moduleKey: null, permModule: 'Finance Ledger' },
  { to: '/admin/support', icon: 'support_agent', label: 'Platform Support', labelKey: 'nav.support', group: 'communicate', moduleKey: null },
  { to: '/admin/roles', icon: 'admin_panel_settings', label: 'Roles & RBAC', labelKey: 'nav.roles_permissions', group: 'settings', moduleKey: 'priest_staff', permModule: 'Settings & RBAC' },
  { to: '/admin/settings', icon: 'settings', label: 'Settings', labelKey: 'nav.settings', group: 'settings', moduleKey: null, permModule: 'Settings & RBAC' },
];

const NAV_GROUP_ORDER = [
  { key: 'daily', labelKey: 'nav.group.daily' },
  { key: 'manage', labelKey: 'nav.group.manage' },
  { key: 'finance', labelKey: 'nav.group.finance' },
  { key: 'communicate', labelKey: 'nav.group.communicate' },
  { key: 'settings', labelKey: 'nav.group.settings' },
];

const SUPER_ADMIN_NAV = [
  { to: '/super/overview', icon: 'dashboard', label: 'Super Admin Overview', labelKey: 'nav.super.overview' },
  { to: '/super/temples', icon: 'temple_hindu', label: 'Temples', labelKey: 'nav.super.temples' },
  { to: '/super/verification', icon: 'verified', label: 'Temple Verification', labelKey: 'nav.super.verification' },
  { to: '/super/plans', icon: 'workspace_premium', label: 'Subscription Plans', labelKey: 'nav.super.plans' },
  { to: '/super/subscriptions', icon: 'credit_score', label: 'Subscriptions', labelKey: 'nav.super.subscriptions' },
  { to: '/super/revenue', icon: 'monitoring', label: 'Revenue', labelKey: 'nav.super.revenue' },
  { to: '/super/users', icon: 'manage_accounts', label: 'Platform Users', labelKey: 'nav.super.users' },
  { to: '/super/tickets', icon: 'confirmation_number', label: 'Tickets', labelKey: 'nav.super.tickets' },
  { to: '/super/settings', icon: 'settings', label: 'Settings', labelKey: 'nav.super.settings' },
  { to: '/super/audit', icon: 'fact_check', label: 'Audit Logs', labelKey: 'nav.super.audit' },
];

const PLATFORM_ROLES = ['super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor'];

const TEMPLEOS_FOOTER_LABEL = 'Powered by TempleOS';

function TempleOsMark({ rail = false, labelled = false }) {
  const glyphSize = rail ? 18 : 13;
  return (
    <span
      className={`portal-templeos-mark ${rail ? 'portal-templeos-mark--rail' : ''}`}
      role={labelled ? 'img' : undefined}
      aria-label={labelled ? TEMPLEOS_FOOTER_LABEL : undefined}
      title={labelled ? TEMPLEOS_FOOTER_LABEL : undefined}
      aria-hidden={labelled ? undefined : 'true'}
    >
      <svg width={glyphSize} height={glyphSize} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 6.5h14M12 6.5v11.5M8.5 18h7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export default function PortalLayout({ children, darshan }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, login, logout, exitImpersonation } = useAuth();
  const { lang, setLang, t } = useI18n();
  const { density, setDensity } = useDensity();
  const { theme, toggleTheme, applyThemeToDocument } = useKovilTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('templeos_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState({
    devotees: [],
    bookings: [],
    receipts: [],
    poojas: [],
    festivals: [],
    staff: [],
  });
  const [searchLoading, setSearchLoading] = useState(false);
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);

  const [showQuickActions, setShowQuickActions] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [notifTab, setNotifTab] = useState('alerts');
  const headerMenusRef = useRef(null);
  const quickActionsBtnRef = useRef(null);
  const notifsBtnRef = useRef(null);
  const profileBtnRef = useRef(null);
  const lastModalTriggerRef = useRef(null);
  const [notifData, setNotifData] = useState({ notifications: [], unreadCount: 0, prefs: null });
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2Fa, setNeeds2Fa] = useState(false);
  const [authError, setAuthError] = useState('');
  const [templeCfg, setTempleCfg] = useState(null);
  const [rolePerms, setRolePerms] = useState(null);
  const [platformCfg, setPlatformCfg] = useState(null);
  const [dismissedAnn, setDismissedAnn] = useState(() => localStorage.getItem('templeos_ann_dismissed') || '');
  const [impersonationNow, setImpersonationNow] = useState(() => Date.now());

  const isSuper = location.pathname.startsWith('/super');
  const demoEnabled = platformCfg?.demo_mode_enabled !== false;
  const canAccessPortal = Boolean(
    user && (isSuper ? PLATFORM_ROLES.includes(user.role) : user.role !== 'devotee')
  );

  useEffect(() => {
    api.get('/public/platform-config').then(setPlatformCfg).catch(() => {});
    if (user && !isSuper && user.role !== 'devotee') {
      api.get('/admin/config').then((res) => {
        setTempleCfg(res.temple);
        setRolePerms(res.rolePermissions || null);
      }).catch(() => {
        setTempleCfg(null);
        setRolePerms(null);
      });
      api
        .get('/admin/notifications')
        .then(setNotifData)
        .catch(() => {});
    } else {
      setTempleCfg(null);
    }
  }, [user, isSuper, location.pathname]);

  // Save whatever data-theme existed before mount and restore it verbatim on unmount.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const hadThemeAttr = root.hasAttribute('data-theme');
    const prevTheme = root.getAttribute('data-theme');
    return () => {
      if (hadThemeAttr && prevTheme !== null) {
        root.setAttribute('data-theme', prevTheme);
      } else {
        root.removeAttribute('data-theme');
      }
    };
  }, []);

  // Apply Kovil Seva Sandal / Temple Night theme strictly while PortalLayout is mounted.
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme, applyThemeToDocument]);

  function openSearchWithFocus() {
    lastModalTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearchOpen(true);
  }

  function closeSearchWithFocus() {
    setSearchOpen(false);
    requestAnimationFrame(() => {
      lastModalTriggerRef.current?.focus?.();
      lastModalTriggerRef.current = null;
    });
  }

  function openAuthWithFocus() {
    lastModalTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setShowAuthModal(true);
  }

  function closeAuthWithFocus() {
    setShowAuthModal(false);
    requestAnimationFrame(() => {
      lastModalTriggerRef.current?.focus?.();
      lastModalTriggerRef.current = null;
    });
  }

  // Live countdown for active Support Grant impersonation sessions
  useEffect(() => {
    if (!user?.impersonated_by) return undefined;
    setImpersonationNow(Date.now());
    const timer = setInterval(() => setImpersonationNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [user?.impersonated_by, user?.impersonation_expires_at]);

  // Ctrl+K / Cmd+K global search shortcut + Escape dismissal for all overlays
  useEffect(() => {
    function onKeyDown(e) {
      if (!isSuper && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        lastModalTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        const hadModal = searchOpen || showAuthModal;
        const popoverTrigger = showQuickActions
          ? quickActionsBtnRef.current
          : showNotifs
          ? notifsBtnRef.current
          : showProfileMenu
          ? profileBtnRef.current
          : null;
        setSearchOpen(false);
        setShowQuickActions(false);
        setShowNotifs(false);
        setShowProfileMenu(false);
        setShowAuthModal(false);
        if (hadModal) {
          requestAnimationFrame(() => {
            lastModalTriggerRef.current?.focus?.();
            lastModalTriggerRef.current = null;
          });
        } else if (popoverTrigger) {
          requestAnimationFrame(() => {
            popoverTrigger.focus?.();
          });
        }
      }
    }
    function onPointerDown(e) {
      if (headerMenusRef.current && !headerMenusRef.current.contains(e.target)) {
        setShowQuickActions(false);
        setShowNotifs(false);
        setShowProfileMenu(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [isSuper, searchOpen, showAuthModal, showQuickActions, showNotifs, showProfileMenu]);

  // Fetch debounced global search results
  useEffect(() => {
    if (!searchOpen || isSuper || !user) return;
    const q = globalSearch.trim();
    if (!q) {
      setSearchResults({ devotees: [], bookings: [], receipts: [], poojas: [], festivals: [], staff: [] });
      setActiveSearchIdx(0);
      return;
    }
    const timer = setTimeout(() => {
      setSearchLoading(true);
      api
        .get(`/admin/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          setSearchResults(res);
          setActiveSearchIdx(0);
        })
        .catch(() => {})
        .finally(() => setSearchLoading(false));
    }, 150);
    return () => clearTimeout(timer);
  }, [globalSearch, searchOpen, isSuper, user]);

  const flatSearchItems = [
    ...(searchResults.devotees || []).map((d) => ({
      key: `dev-${d.id}`,
      group: 'Devotees',
      title: d.full_name,
      sub: `${d.phone}${d.gotra ? ` • ${d.gotra}` : ''}`,
      to: `/admin/devotees?q=${encodeURIComponent(d.phone || d.full_name)}`,
      icon: 'diversity_3',
    })),
    ...(searchResults.bookings || []).map((b) => ({
      key: `bkg-${b.id}`,
      group: 'Bookings',
      title: `${b.booking_code} — ${b.devotee_name}`,
      sub: `${b.service_name} • ${b.status}`,
      to: `/admin/bookings?q=${encodeURIComponent(b.booking_code)}`,
      icon: 'calendar_month',
    })),
    ...(searchResults.receipts || []).map((r) => ({
      key: `rec-${r.id}`,
      group: 'Receipts',
      title: `${r.receipt_no} — ${r.donor_name}`,
      sub: `₹${r.amount} • ${r.cause}`,
      to: `/admin/finance?q=${encodeURIComponent(r.receipt_no)}`,
      icon: 'receipt_long',
    })),
    ...(searchResults.poojas || []).map((p) => ({
      key: `poj-${p.id}`,
      group: 'Poojas',
      title: p.name,
      sub: `${p.category} • ₹${p.price}`,
      to: `/admin/services?q=${encodeURIComponent(p.name)}`,
      icon: 'local_fire_department',
    })),
    ...(searchResults.festivals || []).map((f) => ({
      key: `fes-${f.id}`,
      group: 'Festivals',
      title: f.title,
      sub: new Date(f.festival_date).toLocaleDateString('en-IN'),
      to: `/admin/festivals`,
      icon: 'celebration',
    })),
    ...(searchResults.staff || []).map((s) => ({
      key: `stf-${s.id}`,
      group: 'Staff',
      title: s.full_name,
      sub: `${s.role} • ${s.email}`,
      to: `/admin/roles`,
      icon: 'badge',
    })),
  ];

  async function markNotifRead(n) {
    if (!n.is_read) {
      await api.patch(`/admin/notifications/${n.id}/read`, {}).catch(() => {});
      setNotifData((prev) => {
        const nextList = prev.notifications.map((x) => (x.id === n.id ? { ...x, is_read: true } : x));
        return { ...prev, notifications: nextList, unreadCount: nextList.filter((x) => !x.is_read).length };
      });
    }
    setShowNotifs(false);
    if (n.link) navigate(n.link);
  }

  async function markAllNotifsRead() {
    await api.post('/admin/notifications/read-all', {}).catch(() => {});
    setNotifData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((x) => ({ ...x, is_read: true })),
      unreadCount: 0,
    }));
  }

  async function toggleNotifPref(key) {
    const current = notifData.prefs || { new_booking: true, payment: true, query: true, low_stock: true, approval: true };
    const nextPrefs = { ...current, [key]: !current[key] };
    const saved = await api.put('/admin/notifications/preferences', nextPrefs).catch(() => nextPrefs);
    const refreshed = await api.get('/admin/notifications').catch(() => null);
    if (refreshed) setNotifData(refreshed);
    else setNotifData((prev) => ({ ...prev, prefs: saved }));
  }

  function toggleSidebarCollapse() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('templeos_sidebar_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  }

  const totalAlerts = notifData.unreadCount || 0;
  const isAccountantRestrictedRoute =
    user?.role === 'accountant' &&
    (location.pathname.startsWith('/admin/settings') || location.pathname.startsWith('/admin/roles'));

  let impersonationExpiresAt = user?.impersonation_expires_at || null;
  if (!impersonationExpiresAt) {
    try {
      impersonationExpiresAt = localStorage.getItem('templeos_impersonation_expires_at');
    } catch {}
  }
  const impersonationRemainingMs = impersonationExpiresAt
    ? new Date(impersonationExpiresAt).getTime() - impersonationNow
    : null;
  const impersonationCountdown =
    impersonationRemainingMs === null
      ? null
      : impersonationRemainingMs <= 0
      ? 'Expired'
      : (() => {
          const totalSec = Math.floor(impersonationRemainingMs / 1000);
          const hrs = Math.floor(totalSec / 3600);
          const mins = Math.floor((totalSec % 3600) / 60);
          const secs = totalSec % 60;
          const mm = String(mins).padStart(2, '0');
          const ss = String(secs).padStart(2, '0');
          return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
        })();

  const enabledMods = templeCfg?.enabled_modules;
  const filteredAdminNav = TEMPLE_ADMIN_NAV.map((item) => {
    if (item.to === '/admin/overview') {
      if (user?.role === 'counter_staff') return { ...item, to: '/admin/counter-home', label: 'Counter Home', labelKey: 'nav.counter_home' };
      if (user?.role === 'priest') return { ...item, to: '/admin/priest-home', label: 'Sanctum Home', labelKey: 'nav.sanctum_home' };
      if (user?.role === 'accountant') return { ...item, to: '/admin/accountant-home', label: 'Treasury Home', labelKey: 'nav.treasury_home' };
    }
    return item;
  }).filter((item) => {
    // Role-gated nav: accountants keep treasury/finance scope; Settings & RBAC editing is reserved for Temple Admin.
    if (user?.role === 'accountant' && item.permModule === 'Settings & RBAC') {
      return false;
    }
    if (item.permModule && rolePerms && rolePerms[item.permModule] && !rolePerms[item.permModule].can_view) {
      return false;
    }
    if (Array.isArray(enabledMods) && item.moduleKey) {
      if (item.moduleKey === 'priest_staff' && !enabledMods.includes('priest_staff') && enabledMods.includes('roles') && !enabledMods.includes('inventory')) {
        return true;
      }
      return enabledMods.includes(item.moduleKey);
    }
    return true;
  });
  const navItems = isSuper ? SUPER_ADMIN_NAV : filteredAdminNav;

  const adminRoleKey =
    user?.role === 'counter_staff'
      ? 'role.counter_staff'
      : user?.role === 'priest'
      ? 'role.priest'
      : user?.role === 'accountant'
      ? 'role.accountant'
      : 'role.temple_admin';
  const superRoleKey = PLATFORM_ROLES.includes(user?.role) ? `role.${user.role}` : 'role.super_admin';
  const roleSubtitle = t(isSuper ? superRoleKey : adminRoleKey);
  const templeName = templeCfg?.name || 'Sri Kapaleeshwarar Temple';
  const templeLogoUrl = !isSuper ? templeCfg?.branding?.logo_url || null : null;
  const sidebarPrimaryLabel = isSuper ? t('portal.platform_console') : templeName;
  const sidebarIdentityTitle = `${sidebarPrimaryLabel} — ${roleSubtitle}`;
  function routeForRole(role) {
    if (role === 'devotee') return '/website';
    if (role === 'counter_staff') return '/admin/counter-home';
    if (role === 'priest') return '/admin/priest-home';
    if (role === 'accountant') return '/admin/accountant-home';
    if (PLATFORM_ROLES.includes(role)) return '/super/overview';
    return '/admin/overview';
  }

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await login(email, password, needs2Fa ? totpCode : undefined);
      if (res?.requires2FA) {
        setNeeds2Fa(true);
        return;
      }
      setNeeds2Fa(false);
      setTotpCode('');
      setShowAuthModal(false);
      navigate(routeForRole(res.role));
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function quickSwitch(demoEmail, targetPath) {
    try {
      await login(demoEmail, 'Temple@123');
      if (targetPath) navigate(targetPath);
    } catch {
      if (targetPath) navigate(targetPath);
    }
  }

  if (!canAccessPortal) {
    return (
      <div className="kovil-portal min-h-screen bg-canvas text-ink flex flex-col items-center justify-center p-4 relative">
        <div className="w-full max-w-md flex justify-end items-center gap-2 mb-3">
          <div className="inline-flex items-center rounded-pill border border-border bg-surface p-0.5 text-label-sm font-label" role="group" aria-label={t('header.language')}>
            <button
              type="button"
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-pill transition-colors ${lang === 'en' ? 'bg-primary text-on-primary font-semibold' : 'text-text-secondary hover:text-text-primary'}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('ta')}
              aria-pressed={lang === 'ta'}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-pill transition-colors ${lang === 'ta' ? 'bg-primary text-on-primary font-semibold' : 'text-text-secondary hover:text-text-primary'}`}
            >
              தமிழ்
            </button>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'night' ? 'Switch to Sandal theme' : 'Switch to Temple Night theme'}
            aria-pressed={theme === 'night'}
            title={theme === 'night' ? 'Sandal theme' : 'Temple Night theme'}
            className="w-11 h-11 inline-flex items-center justify-center rounded-pill border border-border bg-surface text-text-primary hover:border-outline transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {theme === 'night' ? 'light_mode' : 'dark_mode'}
            </span>
          </button>
        </div>
        <div className="max-w-md w-full portal-card p-7 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-md portal-sidebar-logo flex items-center justify-center shadow-sm shrink-0">
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">temple_hindu</span>
            </div>
            <div>
              <p className="font-serif text-subheading-accent text-accent-text">Sacred stewardship</p>
              <h1 className="font-display text-heading-md text-ink leading-tight">
                {isSuper ? 'Super Admin Sign In' : 'TempleOS Staff Sign In'}
              </h1>
              <p className="text-label-sm text-muted">
                {user
                  ? `Signed in as ${user.full_name} (${user.role.replace('_', ' ')}). Authorized role required.`
                  : 'Authorized account required to continue.'}
              </p>
            </div>
          </div>

          {authError && (
            <div role="alert" className="p-2.5 rounded bg-error-container text-on-error-container text-body-md">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="flex flex-col gap-3">
            <div>
              <label htmlFor="portal-gate-email" className="block text-label-md text-on-surface-variant mb-1">Email</label>
              <input
                id="portal-gate-email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink"
                required
              />
            </div>
            <div>
              <label htmlFor="portal-gate-password" className="block text-label-md text-on-surface-variant mb-1">Password</label>
              <input
                id="portal-gate-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink"
                required
              />
            </div>
            {needs2Fa && (
              <div>
                <label htmlFor="portal-gate-totp" className="block text-label-md text-on-surface-variant mb-1">2FA Authenticator Code</label>
                <input
                  id="portal-gate-totp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  placeholder="6-digit TOTP"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline font-mono bg-surface text-ink"
                  required
                />
              </div>
            )}
            <button
              type="submit"
              className="mt-1 min-h-[48px] py-2.5 rounded-pill bg-accent-cta text-on-primary font-label text-label-lg hover:bg-primary-hover transition-colors"
            >
              Sign In
            </button>
          </form>

          {user && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant text-label-md">
              <button
                type="button"
                onClick={() => navigate(user.role === 'devotee' ? '/website' : '/admin/overview')}
                className="min-h-[44px] inline-flex items-center text-primary-text hover:underline"
              >
                Go to My Portal
              </button>
              <button type="button" onClick={logout} className="min-h-[44px] inline-flex items-center text-error hover:underline">
                Sign Out
              </button>
            </div>
          )}

          {demoEnabled && (
            <div className="pt-3 border-t border-outline-variant">
              <div className="flex items-center justify-between mb-2">
                <span className="text-label-sm text-on-surface-variant">Quick Demo Login (Testing Mode)</span>
                <span className="px-2 py-0.5 rounded-pill bg-status-pending-bg text-status-pending text-label-sm">Demo ON</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => quickSwitch('admin@kapaleeshwarar.org', '/admin/overview')}
                  className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm hover:opacity-90 transition-opacity"
                >
                  Temple Admin
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('counter@kapaleeshwarar.org', '/admin/counter-home')}
                  className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm hover:opacity-90 transition-opacity"
                >
                  Counter
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('priest@kapaleeshwarar.org', '/admin/priest-home')}
                  className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm hover:opacity-90 transition-opacity"
                >
                  Priest
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('finance@kapaleeshwarar.org', '/admin/accountant-home')}
                  className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm hover:opacity-90 transition-opacity"
                >
                  Accountant
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('superadmin@templeos.in', '/super/overview')}
                  className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-secondary-container text-on-secondary-container text-label-sm hover:opacity-90 transition-opacity"
                >
                  Super Admin
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('devotee@templeos.in', '/website')}
                  className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-tertiary-container text-on-tertiary-container text-label-sm hover:opacity-90 transition-opacity"
                >
                  Devotee
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="kovil-portal min-h-screen flex bg-canvas text-ink">
      <a
        href="#portal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:min-h-[44px] focus:inline-flex focus:items-center focus:rounded-pill focus:bg-primary focus:text-on-primary focus:shadow-popover"
      >
        Skip to main content
      </a>

      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 portal-overlay-backdrop z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar — Kovil Seva deep maroon / espresso-maroon rail with gold left-edge active bar */}
      <aside
        className={`portal-sidebar fixed lg:sticky lg:top-0 lg:h-screen inset-y-0 left-0 z-40 shrink-0 flex flex-col justify-between transition-[width,transform,visibility] duration-200 ${
          sidebarCollapsed ? 'w-64 lg:w-[76px]' : 'w-64 lg:w-[244px]'
        } ${sidebarOpen ? 'translate-x-0 visible' : '-translate-x-full invisible lg:visible lg:translate-x-0'}`}
      >
        <div className="overflow-y-auto flex-1">
          <div
            className={`border-b border-white/10 min-h-16 ${
              sidebarCollapsed
                ? 'px-3 py-2 flex items-center justify-between gap-1.5 lg:px-2 lg:py-2 lg:flex-col lg:justify-center'
                : 'px-3 py-2 flex items-center justify-between gap-1.5'
            }`}
          >
            <div
              className={`flex items-center min-w-0 gap-2.5 ${
                sidebarCollapsed ? 'flex-1 justify-start lg:flex-none lg:justify-center' : 'flex-1'
              }`}
              title={sidebarCollapsed ? sidebarIdentityTitle : undefined}
            >
              {templeLogoUrl ? (
                <img
                  src={templeLogoUrl}
                  alt={sidebarCollapsed ? sidebarIdentityTitle : ''}
                  aria-label={sidebarCollapsed ? sidebarIdentityTitle : undefined}
                  title={sidebarCollapsed ? sidebarIdentityTitle : undefined}
                  className="w-9 h-9 rounded-md object-cover shrink-0 shadow-sm border border-white/15 bg-white/10"
                />
              ) : (
                <div
                  role={sidebarCollapsed ? 'img' : undefined}
                  aria-label={sidebarCollapsed ? sidebarIdentityTitle : undefined}
                  title={sidebarCollapsed ? sidebarIdentityTitle : undefined}
                  className="w-9 h-9 rounded-md portal-sidebar-logo flex items-center justify-center shrink-0 shadow-sm"
                >
                  <PortalNavIcon name={isSuper ? 'shield_person' : 'temple_hindu'} active size={20} />
                </div>
              )}
              <div className={`min-w-0 flex-1 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                <div className="font-display text-title-md text-on-dark leading-tight line-clamp-2 break-words">
                  {sidebarPrimaryLabel}
                </div>
                <div className="text-label-sm text-on-dark-muted font-label mt-0.5 truncate">
                  {roleSubtitle}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              title={sidebarCollapsed ? t('header.expand_sidebar') : t('header.collapse_sidebar')}
              aria-label={sidebarCollapsed ? t('header.expand_sidebar') : t('header.collapse_sidebar')}
              className="hidden lg:inline-flex min-w-[44px] min-h-[44px] items-center justify-center rounded-md text-on-dark-muted hover:bg-white/10 hover:text-on-dark shrink-0 transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {sidebarCollapsed ? 'left_panel_open' : 'left_panel_close'}
              </span>
            </button>
          </div>

          <nav className="p-2.5 flex flex-col gap-2 text-body-md">
            {isSuper ? (
              <div className="flex flex-col gap-0.5">
                {navItems.map((item) => {
                  const label = item.labelKey ? t(item.labelKey) : item.label;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setSidebarOpen(false)}
                      title={sidebarCollapsed ? label : undefined}
                      aria-label={sidebarCollapsed ? label : undefined}
                      className={({ isActive }) =>
                        `relative flex items-center ${sidebarCollapsed ? 'lg:justify-center' : 'justify-between'} px-3 py-2 min-h-[44px] rounded-md transition-colors ${
                          isActive
                            ? 'portal-nav-active font-label'
                            : 'text-on-dark-muted hover:bg-white/10 hover:text-on-dark'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <span className="flex items-center gap-3 min-w-0">
                          <PortalNavIcon name={item.icon} active={isActive} size={sidebarCollapsed ? 22 : 20} />
                          {!sidebarCollapsed && <span className="leading-snug break-words">{label}</span>}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            ) : (
              NAV_GROUP_ORDER.map((grp, gIdx) => {
                const groupItems = navItems.filter((i) => i.group === grp.key);
                if (!groupItems.length) return null;
                return (
                  <div key={grp.key} className={`flex flex-col gap-0.5 ${gIdx > 0 ? 'pt-1.5 border-t border-white/10' : ''}`}>
                    {!sidebarCollapsed && (
                      <div className="px-3 pb-1 text-label-sm font-label font-semibold text-on-dark-muted/85">
                        {t(grp.labelKey)}
                      </div>
                    )}
                    {groupItems.map((item) => {
                      const label = item.labelKey ? t(item.labelKey) : item.label;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          onClick={() => setSidebarOpen(false)}
                          title={sidebarCollapsed ? label : undefined}
                          aria-label={sidebarCollapsed ? label : undefined}
                          className={({ isActive }) =>
                            `relative flex items-center ${sidebarCollapsed ? 'lg:justify-center' : 'justify-between'} px-3 py-2 min-h-[44px] rounded-md transition-colors ${
                              isActive
                                ? 'portal-nav-active font-label'
                                : 'text-on-dark-muted hover:bg-white/10 hover:text-on-dark'
                            }`
                          }
                        >
                          {({ isActive }) => (
                            <span className="flex items-center gap-3 min-w-0">
                              <PortalNavIcon name={item.icon} active={isActive} size={sidebarCollapsed ? 22 : 20} />
                              <span className={`${sidebarCollapsed ? 'lg:hidden' : ''} leading-snug break-words`}>
                                {label}
                              </span>
                            </span>
                          )}
                        </NavLink>
                      );
                    })}
                  </div>
                );
              })
            )}
          </nav>

          {/* Portal Switcher */}
          {!sidebarCollapsed && (
            <div className="mx-3 mt-2 mb-3 p-3 rounded-md bg-white/5 border border-white/10">
              <div className="text-label-sm font-label text-on-dark-muted uppercase tracking-wider mb-2">
                {t('header.switch_portal')}
              </div>
              <div className="grid grid-cols-1 gap-1.5 text-label-md">
                <button
                  type="button"
                  onClick={() => navigate('/admin/overview')}
                  className={`text-left px-2.5 py-2 min-h-[44px] rounded-md flex items-center gap-2.5 transition-colors ${
                    !isSuper ? 'portal-active-switcher font-semibold' : 'text-on-dark-muted hover:bg-white/10 hover:text-on-dark'
                  }`}
                >
                  <PortalNavIcon name="temple_hindu" active={!isSuper} size={18} />
                  {t('portal.temple_admin')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/super/overview')}
                  className={`text-left px-2.5 py-2 min-h-[44px] rounded-md flex items-center gap-2.5 transition-colors ${
                    isSuper ? 'portal-active-switcher font-semibold' : 'text-on-dark-muted hover:bg-white/10 hover:text-on-dark'
                  }`}
                >
                  <PortalNavIcon name="shield_person" active={isSuper} size={18} />
                  {t('portal.super_admin')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/website')}
                  className="text-left px-2.5 py-2 min-h-[44px] rounded-md flex items-center gap-2.5 text-on-dark-muted hover:bg-white/10 hover:text-on-dark transition-colors"
                >
                  <PortalNavIcon name="public" size={18} />
                  {t('portal.public_website')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/bookings')}
                  className="text-left px-2.5 py-2 min-h-[44px] rounded-md flex items-center gap-2.5 text-on-dark-muted hover:bg-white/10 hover:text-on-dark transition-colors"
                >
                  <PortalNavIcon name="smartphone" size={18} />
                  {t('portal.devotee_mobile')}
                </button>
              </div>
            </div>
          )}

          {/* Mobile Drawer Language Switcher (<640px) */}
          <div className="sm:hidden mx-3 mb-3 pt-2 border-t border-white/10 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              className={`flex-1 min-h-[44px] rounded-pill text-label-sm font-label transition-colors ${lang === 'en' ? 'portal-active-switcher font-semibold' : 'text-on-dark-muted border border-white/15 hover:bg-white/10'}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('ta')}
              aria-pressed={lang === 'ta'}
              className={`flex-1 min-h-[44px] rounded-pill text-label-sm font-label transition-colors ${lang === 'ta' ? 'portal-active-switcher font-semibold' : 'text-on-dark-muted border border-white/15 hover:bg-white/10'}`}
            >
              தமிழ்
            </button>
          </div>
        </div>

        <div className={`portal-sidebar-footer px-4 py-4 flex items-center ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
          <div className="flex items-center gap-2 min-w-0">
            <TempleOsMark />
            <span className="portal-sidebar-powered text-label-sm font-label font-semibold truncate">
              Powered by TempleOS
            </span>
          </div>
        </div>
        {sidebarCollapsed && (
          <div className="portal-sidebar-footer hidden lg:flex px-2 pt-3 pb-5 flex-col items-center gap-1.5">
            <TempleOsMark rail labelled />
            <button
              type="button"
              onClick={() =>
                navigate(
                  isSuper
                    ? '/admin/overview'
                    : PLATFORM_ROLES.includes(user?.role)
                    ? '/super/overview'
                    : '/website'
                )
              }
              title={
                isSuper
                  ? `Switch to ${t('portal.temple_admin')}`
                  : PLATFORM_ROLES.includes(user?.role)
                  ? `Switch to ${t('portal.super_admin')}`
                  : `Open ${t('portal.public_website')}`
              }
              aria-label={
                isSuper
                  ? `Switch to ${t('portal.temple_admin')}`
                  : PLATFORM_ROLES.includes(user?.role)
                  ? `Switch to ${t('portal.super_admin')}`
                  : `Open ${t('portal.public_website')}`
              }
              className="w-11 h-11 rounded-md text-on-dark-muted hover:bg-white/10 hover:text-on-dark flex items-center justify-center transition-colors"
            >
              <PortalNavIcon name="portal_switch" size={20} />
            </button>
          </div>
        )}
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="portal-header min-h-16 px-1.5 sm:px-5 lg:px-6 py-2 flex items-center justify-between gap-1 sm:gap-4 sticky top-0 z-20">
          {/* Zone 1: Compact mobile temple identity (<lg); desktop header has no duplicate page title */}
          <div className="flex lg:hidden items-center gap-1 sm:gap-2.5 min-w-0 flex-1 md:flex-initial">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="w-11 h-11 inline-flex items-center justify-center rounded-full text-text-primary hover:bg-surface-container shrink-0 transition-colors"
              aria-label={t('header.open_menu')}
              title={t('header.open_menu')}
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">menu</span>
            </button>
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              {templeLogoUrl ? (
                <img
                  src={templeLogoUrl}
                  alt=""
                  className="w-5 h-5 sm:w-7 sm:h-7 rounded-full object-cover shrink-0 border border-border"
                />
              ) : (
                <span className="w-5 h-5 sm:w-7 sm:h-7 rounded-full portal-sidebar-logo flex items-center justify-center shrink-0" aria-hidden="true">
                  <PortalNavIcon name={isSuper ? 'shield_person' : 'temple_hindu'} active size={14} />
                </span>
              )}
              <span
                title={isSuper ? t('portal.platform_console') : templeName}
                className="font-display text-[13px] sm:text-title-md text-text-primary truncate leading-tight min-w-0"
              >
                {isSuper ? t('portal.platform_console') : templeName}
              </span>
            </div>
          </div>

          {/* Zone 2: Pill Search — left-aligned at desktop, centered in the middle band on tablets */}
          <div className="hidden md:flex flex-1 min-w-0 items-center justify-center lg:justify-start">
            {!isSuper && user && (
              <button
                type="button"
                onClick={openSearchWithFocus}
                aria-label="Global Search (Ctrl+K)"
                title="Global Search (Ctrl+K)"
                className="hidden md:flex items-center flex-1 max-w-xl h-11 px-4 gap-2.5 rounded-full bg-surface-container-low hover:bg-surface-container border border-border/80 text-body-md text-muted hover:text-ink transition-colors text-left"
              >
                <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">search</span>
                <span className="flex-1 min-w-0 truncate">{t('header.search_placeholder')}</span>
                <kbd className="hidden lg:inline-flex items-center px-2 py-0.5 text-[11px] font-mono text-muted bg-surface border border-border rounded-md shrink-0">
                  Ctrl K
                </kbd>
              </button>
            )}
          </div>

          {/* Zone 3: Calm Right Icon Utilities + Circular Avatar */}
          <div ref={headerMenusRef} className="flex items-center gap-0 sm:gap-1.5 shrink-0">
            {!isSuper && user && (
              <button
                type="button"
                onClick={openSearchWithFocus}
                aria-label="Global Search (Ctrl+K)"
                title="Global Search (Ctrl+K)"
                className="md:hidden w-11 h-11 inline-flex items-center justify-center rounded-full text-text-primary hover:bg-surface-container shrink-0 transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">search</span>
              </button>
            )}

            {darshan && (
              <button
                type="button"
                onClick={() => navigate(isSuper ? '/super/overview' : '/admin/communications')}
                className="hidden sm:inline-flex min-h-[44px] min-w-[44px] xl:px-3.5 items-center justify-center gap-2 rounded-full xl:bg-status-live-bg/70 hover:bg-status-live-bg xl:border xl:border-status-live/25 text-status-live text-label-sm font-label font-semibold transition-colors shrink-0"
                title={`${t('status.live')}: ${darshan.darshan_status} (${darshan.queue_wait_mins}m queue wait)`}
                aria-label={`Live Darshan: ${darshan.darshan_status}, ${darshan.queue_wait_mins} minutes wait`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-status-live animate-pulse shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline tabular-nums whitespace-nowrap">
                  {t('status.live')} · {darshan.queue_wait_mins}m
                </span>
              </button>
            )}

            {!isSuper && user && (
              <div className="relative">
                <button
                  ref={notifsBtnRef}
                  type="button"
                  onClick={() => {
                    setShowNotifs((v) => !v);
                    setShowQuickActions(false);
                    setShowProfileMenu(false);
                  }}
                  aria-expanded={showNotifs}
                  aria-haspopup="dialog"
                  aria-label={t('header.notifications')}
                  title={t('header.notifications')}
                  className="relative w-11 h-11 inline-flex items-center justify-center rounded-full text-text-primary hover:bg-surface-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[21px]" aria-hidden="true">notifications</span>
                  {totalAlerts > 0 && (
                    <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-status-cancelled text-on-status-cancelled text-[10px] font-label font-bold tabular-nums flex items-center justify-center shadow-sm ring-2 ring-surface">
                      {totalAlerts}
                    </span>
                  )}
                </button>
                {showNotifs && (
                  <div
                    role="dialog"
                    aria-label={t('header.notifications')}
                    className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-[4.25rem] sm:top-full sm:mt-2 sm:w-96 bg-surface border border-outline/60 rounded-lg shadow-popover z-40 overflow-hidden flex flex-col max-h-[75vh]"
                  >
                    <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2 bg-canvas">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setNotifTab('alerts')}
                          className={`min-h-[44px] px-3 py-1 rounded-full text-label-md font-label font-semibold whitespace-nowrap ${
                            notifTab === 'alerts' ? 'bg-primary text-on-primary' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {t('header.notifications')} ({totalAlerts})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifTab('prefs')}
                          className={`min-h-[44px] px-3 py-1 rounded-full text-label-md font-label font-semibold whitespace-nowrap ${
                            notifTab === 'prefs' ? 'bg-primary text-on-primary' : 'text-muted hover:text-ink'
                          }`}
                        >
                          Preferences
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowNotifs(false);
                          notifsBtnRef.current?.focus?.();
                        }}
                        aria-label="Close notifications"
                        title="Close notifications"
                        className="w-11 h-11 inline-flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container shrink-0"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
                      </button>
                    </div>

                    {notifTab === 'alerts' ? (
                      <div className="p-3 overflow-y-auto flex flex-col gap-2">
                        {totalAlerts > 0 && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={markAllNotifsRead}
                              className="min-h-[44px] px-3 inline-flex items-center text-label-sm font-label text-primary-text hover:underline"
                            >
                              Mark all read
                            </button>
                          </div>
                        )}
                        {(notifData.notifications || []).length === 0 ? (
                          <div className="text-body-md text-on-surface-variant py-4 text-center">
                            {t('header.no_notifications')}
                          </div>
                        ) : (
                          notifData.notifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => markNotifRead(n)}
                              className={`min-h-[44px] text-left p-2.5 rounded-md border transition-colors flex flex-col gap-0.5 ${
                                n.is_read
                                  ? 'bg-surface border-border text-muted'
                                  : 'bg-primary-container/50 border-primary/30 text-ink'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-label text-label-md font-semibold">{n.title}</span>
                                {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
                              </div>
                              {n.body && <span className="text-label-sm text-on-surface-variant">{n.body}</span>}
                            </button>
                          ))
                        )}
                      </div>
                    ) : (
                      <div className="p-3 flex flex-col gap-1 text-body-md">
                        {[
                          ['new_booking', 'New Bookings'],
                          ['payment', 'Payments & Donations'],
                          ['query', 'Devotee Queries'],
                          ['low_stock', 'Low Inventory Alerts'],
                          ['approval', 'Approvals Needed'],
                        ].map(([k, lbl]) => {
                          const checked = notifData.prefs ? notifData.prefs[k] !== false : true;
                          return (
                            <label key={k} className="min-h-[44px] px-2 rounded-md hover:bg-surface-container-low flex items-center justify-between gap-2 cursor-pointer">
                              <span className="text-on-surface">{lbl}</span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleNotifPref(k)}
                                className="w-4 h-4 accent-primary"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Theme Toggle — visible for ALL portal roles (Temple Admin & Super Admin) */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'night' ? 'Switch to Sandal theme' : 'Switch to Temple Night theme'}
              aria-pressed={theme === 'night'}
              title={theme === 'night' ? 'Switch to Sandal theme' : 'Switch to Temple Night theme'}
              className="w-11 h-11 inline-flex items-center justify-center rounded-full text-text-primary hover:bg-surface-container shrink-0 transition-colors"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                {theme === 'night' ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            {!isSuper && user && (
              <div className="relative">
                <button
                  ref={quickActionsBtnRef}
                  type="button"
                  aria-expanded={showQuickActions}
                  aria-haspopup="menu"
                  aria-label={t('header.quick')}
                  title={t('header.quick')}
                  onClick={() => {
                    setShowQuickActions((v) => !v);
                    setShowNotifs(false);
                    setShowProfileMenu(false);
                  }}
                  className="w-11 h-11 inline-flex items-center justify-center rounded-full text-text-primary hover:bg-surface-container shrink-0 transition-colors"
                >
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">apps</span>
                </button>
                {showQuickActions && (
                  <div
                    role="menu"
                    aria-label={t('header.quick')}
                    className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-[4.25rem] sm:top-full sm:mt-2 sm:w-80 bg-surface border border-outline/60 rounded-lg shadow-popover z-40 p-2 grid grid-cols-2 gap-1"
                  >
                    {[
                      { label: 'New Booking', icon: 'point_of_sale', to: '/admin/counter' },
                      { label: 'New Donation', icon: 'volunteer_activism', to: '/admin/finance?action=new-donation' },
                      { label: 'Add Devotee', icon: 'person_add', to: '/admin/devotees?action=new' },
                      { label: 'Record Expense', icon: 'receipt_long', to: '/admin/finance?action=new-expense' },
                      { label: 'Broadcast Update', icon: 'campaign', to: '/admin/communications?action=broadcast' },
                      { label: 'Change Darshan Status', icon: 'temple_hindu', to: '/admin/overview#darshan-control' },
                    ].map((qa) => (
                      <button
                        key={qa.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowQuickActions(false);
                          navigate(qa.to);
                        }}
                        className="min-h-[60px] text-left p-2.5 rounded-md text-label-sm font-label text-ink hover:bg-surface-container-low flex flex-col items-start justify-center gap-1 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[20px] text-primary-text" aria-hidden="true">{qa.icon}</span>
                        <span className="leading-tight">{qa.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {user ? (
              <div className="relative">
                <button
                  ref={profileBtnRef}
                  type="button"
                  onClick={() => {
                    setShowProfileMenu((v) => !v);
                    setShowQuickActions(false);
                    setShowNotifs(false);
                  }}
                  aria-expanded={showProfileMenu}
                  aria-haspopup="menu"
                  aria-label={`${t('header.account_menu')} — ${user.full_name}`}
                  title={`${user.full_name} (${user.role.replace('_', ' ')})`}
                  className="w-11 h-11 rounded-full inline-flex items-center justify-center hover:bg-surface-container transition-colors shrink-0"
                >
                  <span className="w-9 h-9 rounded-full bg-primary text-on-primary text-label-sm font-label font-bold inline-flex items-center justify-center shrink-0 ring-2 ring-border">
                    {(user.full_name || 'U').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                </button>
                {showProfileMenu && (
                  <div
                    role="menu"
                    aria-label={t('header.account_menu')}
                    className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-[4.25rem] sm:top-full sm:mt-2 sm:w-72 bg-surface border border-outline/60 rounded-lg shadow-popover z-40 py-2 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 border-b border-border bg-surface-container-low">
                      <div className="text-label-md font-label font-semibold text-ink truncate">{user.full_name}</div>
                      <div className="text-label-sm text-muted truncate">{user.email}</div>
                      <div className="mt-1.5 inline-flex px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-badge-sm capitalize">
                        {user.role.replace('_', ' ')}
                      </div>
                    </div>

                    {/* Language Toggle inside Profile Menu */}
                    <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-3">
                      <span className="text-label-sm font-label text-muted">{t('header.language')}</span>
                      <div
                        className="inline-flex items-center rounded-full border border-border bg-canvas p-0.5 text-label-sm font-label shrink-0"
                        role="group"
                        aria-label={t('header.language')}
                      >
                        <button
                          type="button"
                          onClick={() => setLang('en')}
                          aria-pressed={lang === 'en'}
                          className={`min-h-[44px] min-w-[44px] px-3 rounded-full transition-colors ${
                            lang === 'en' ? 'bg-primary text-on-primary font-semibold' : 'text-muted hover:text-ink'
                          }`}
                        >
                          EN
                        </button>
                        <button
                          type="button"
                          onClick={() => setLang('ta')}
                          aria-pressed={lang === 'ta'}
                          className={`min-h-[44px] min-w-[44px] px-3 rounded-full transition-colors ${
                            lang === 'ta' ? 'bg-primary text-on-primary font-semibold' : 'text-muted hover:text-ink'
                          }`}
                        >
                          தமிழ்
                        </button>
                      </div>
                    </div>

                    {/* Density Toggle inside Profile Menu (admin only) */}
                    {!isSuper && (
                      <div className="px-4 py-2.5 border-b border-border flex flex-col gap-1.5">
                        <span className="text-label-sm font-label text-muted">{t('header.density')}</span>
                        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t('header.density')}>
                          <button
                            type="button"
                            onClick={() => setDensity('comfortable')}
                            aria-pressed={density === 'comfortable'}
                            className={`min-h-[44px] px-2.5 rounded-full text-label-sm font-label border transition-colors ${
                              density === 'comfortable'
                                ? 'bg-primary text-on-primary border-primary font-semibold'
                                : 'bg-surface text-ink border-border hover:bg-surface-container-low'
                            }`}
                          >
                            {t('header.density_comfortable')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDensity('compact')}
                            aria-pressed={density === 'compact'}
                            className={`min-h-[44px] px-2.5 rounded-full text-label-sm font-label border transition-colors ${
                              density === 'compact'
                                ? 'bg-primary text-on-primary border-primary font-semibold'
                                : 'bg-surface text-ink border-border hover:bg-surface-container-low'
                            }`}
                          >
                            {t('header.density_compact')}
                          </button>
                        </div>
                      </div>
                    )}

                    {(isSuper || user.role !== 'accountant') && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowProfileMenu(false);
                          navigate(isSuper ? '/super/settings' : '/admin/settings');
                        }}
                        className="w-full min-h-[44px] text-left px-4 py-2.5 text-label-md font-label text-ink hover:bg-surface-container-low flex items-center gap-2.5 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px] text-primary-text" aria-hidden="true">settings</span>
                        <span>Settings</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileMenu(false);
                        logout();
                      }}
                      className="w-full min-h-[44px] text-left px-4 py-2.5 text-label-md font-label text-status-cancelled hover:bg-status-cancelled-bg/50 flex items-center gap-2.5 transition-colors border-t border-border"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
                      <span>{t('header.sign_out')}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
                  aria-label={t('header.language')}
                  title={lang === 'en' ? 'Switch to Tamil' : 'Switch to English'}
                  className="min-h-[44px] min-w-[44px] px-2.5 rounded-full border border-border bg-surface text-label-sm font-label text-ink hover:bg-surface-container-low transition-colors"
                >
                  {lang === 'en' ? 'தமிழ்' : 'EN'}
                </button>
                <button
                  type="button"
                  onClick={openAuthWithFocus}
                  className="min-h-[44px] px-4 rounded-full bg-accent-cta text-on-primary font-label text-label-md hover:bg-primary-hover transition-colors whitespace-nowrap"
                >
                  {t('header.sign_in')}
                </button>
              </div>
            )}
          </div>
        </header>

        {!isSuper && platformCfg?.maintenance_mode && (
          <div className="bg-status-pending-bg text-status-pending border-b border-status-pending/30 px-4 lg:px-8 py-2.5 text-label-md flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">engineering</span>
            <span><strong>Maintenance Notice:</strong> {platformCfg.maintenance_banner}</span>
          </div>
        )}

        {!isSuper && platformCfg?.announcement_banner?.enabled && platformCfg.announcement_banner.text && dismissedAnn !== platformCfg.announcement_banner.text && (
          <div className="bg-primary-container text-on-primary-container border-b border-primary/20 px-4 lg:px-8 py-2.5 text-label-md flex items-center justify-between gap-2">
            <span>{platformCfg.announcement_banner.text}</span>
            {platformCfg.announcement_banner.dismissible && (
              <button
                onClick={() => {
                  localStorage.setItem('templeos_ann_dismissed', platformCfg.announcement_banner.text);
                  setDismissedAnn(platformCfg.announcement_banner.text);
                }}
                aria-label="Dismiss announcement"
                className="font-bold"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {user?.impersonated_by && (
          <SupportGrantBanner
            operatorEmail={user.impersonated_by.email}
            reason={user.impersonation_reason}
            countdown={impersonationCountdown}
            expired={impersonationRemainingMs <= 0}
            onExit={() => {
              exitImpersonation();
              navigate('/super/temples');
            }}
          />
        )}

        <main id="portal-main" tabIndex={-1} className="w-full p-4 sm:p-6 lg:p-8 xl:px-10 2xl:px-12 flex-1 flex flex-col">
          {!user ? (
            <div className="flex-1 flex items-center justify-center py-8">
              <div className="max-w-lg w-full portal-card p-6 sm:p-8 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[24px]">lock</span>
              </div>
              <h2 className="font-display text-headline-md text-on-surface">
                {isSuper ? 'Super Admin Sign In Required' : 'Temple Admin Sign In Required'}
              </h2>
              <p className="text-body-md text-on-surface-variant">
                Please sign in with an authorized account to access {isSuper ? 'Super Admin Control Centre' : 'Temple Admin operations'}.
              </p>
              <div className="flex flex-wrap justify-center gap-2 mt-2">
                <button
                  onClick={openAuthWithFocus}
                  className="min-h-[44px] px-4 py-2 rounded-pill bg-accent-cta text-on-primary font-label text-label-md hover:bg-primary-hover transition-colors"
                >
                  Open Sign In
                </button>
                <button
                  onClick={() =>
                    quickSwitch(isSuper ? 'superadmin@templeos.in' : 'admin@kapaleeshwarar.org')
                  }
                  className="min-h-[44px] px-4 py-2 rounded-pill border border-outline bg-surface text-ink font-label text-label-md hover:bg-canvas transition-colors"
                >
                  Demo {isSuper ? 'Super Admin' : 'Temple Admin'} Login
                </button>
              </div>
              </div>
            </div>
          ) : isSuper && !PLATFORM_ROLES.includes(user.role) ? (
            <div className="flex-1 flex items-center justify-center py-8">
              <div className="max-w-lg w-full portal-card border-status-cancelled/30 p-6 sm:p-8 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-error-container text-on-error-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[24px]">gpp_bad</span>
              </div>
              <h2 className="font-display text-headline-md text-on-surface">Super Admin Access Required</h2>
              <p className="text-body-md text-on-surface-variant">
                You are signed in as <strong>{user.full_name}</strong> ({user.role.replace('_', ' ')}). Temple users cannot access Super Admin controls.
              </p>
              <div className="flex gap-2 mt-2">
                <button
                  onClick={() => navigate('/admin/overview')}
                  className="min-h-[44px] px-4 py-2 rounded-pill bg-accent-cta text-on-primary font-label text-label-md hover:bg-primary-hover transition-colors"
                >
                  Go to Temple Admin
                </button>
                <button
                  onClick={openAuthWithFocus}
                  className="min-h-[44px] px-4 py-2 rounded-pill border border-outline bg-surface text-ink font-label text-label-md hover:bg-canvas transition-colors"
                >
                  Switch Account
                </button>
              </div>
              </div>
            </div>
          ) : isAccountantRestrictedRoute ? (
            <div className="flex-1 flex items-center justify-center py-8">
              <div className="max-w-lg w-full portal-card p-6 sm:p-8 text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-pill bg-status-pending-bg text-status-pending flex items-center justify-center">
                  <span className="material-symbols-outlined text-[24px]">lock</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-pill bg-status-pending-bg text-status-pending border border-status-pending/30 text-label-sm font-label font-semibold">
                  Restricted for Accountant
                </span>
                <h2 className="font-display text-heading-md text-ink">Settings &amp; RBAC are managed by Temple Admin</h2>
                <p className="text-body-md text-muted">
                  Your accountant role has read-only oversight of finance operations. Organisation settings, role assignments and permission changes require a Temple Admin account.
                </p>
                <button
                  onClick={() => navigate('/admin/accountant-home')}
                  className="mt-2 min-h-[44px] px-4 py-2 rounded-pill bg-accent-cta text-on-primary font-label text-label-md hover:bg-primary-hover transition-colors"
                >
                  Back to Treasury Home
                </button>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Sign In Modal */}
      {showAuthModal && (
        <div
          className="fixed inset-0 portal-overlay-backdrop z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Sign In to TempleOS"
          onClick={closeAuthWithFocus}
        >
          <div
            className="portal-modal-panel max-w-md w-full p-6 overscroll-contain max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-headline-md text-on-surface">Sign In to TempleOS</h2>
              <button
                type="button"
                onClick={closeAuthWithFocus}
                aria-label="Close sign in dialog"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-pill hover:bg-canvas"
              >
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            {authError && (
              <div role="alert" className="mb-3 p-2.5 rounded bg-error-container text-on-error-container text-body-md">
                {authError}
              </div>
            )}
            <form onSubmit={handleLogin} className="flex flex-col gap-3">
              <div>
                <label htmlFor="portal-modal-email" className="block text-label-md text-on-surface-variant mb-1">Email</label>
                <input
                  id="portal-modal-email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink"
                  required
                />
              </div>
              <div>
                <label htmlFor="portal-modal-password" className="block text-label-md text-on-surface-variant mb-1">Password</label>
                <input
                  id="portal-modal-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink"
                  required
                />
              </div>
              {needs2Fa && (
                <div>
                  <label htmlFor="portal-modal-totp" className="block text-label-md text-on-surface-variant mb-1">2FA Authenticator Code</label>
                  <input
                    id="portal-modal-totp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    spellCheck={false}
                    placeholder="6-digit TOTP"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline font-mono bg-surface text-ink"
                    required
                  />
                </div>
              )}
              <button
                type="submit"
                className="mt-2 min-h-[48px] py-2.5 rounded-pill bg-accent-cta text-on-primary font-label text-label-lg hover:bg-primary-hover transition-colors"
              >
                Sign In
              </button>
            </form>
            {demoEnabled && (
              <div className="mt-4 pt-4 border-t border-outline-variant">
                <div className="text-label-sm text-on-surface-variant mb-2">Quick Demo Login (Testing Mode)</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => { quickSwitch('admin@kapaleeshwarar.org', '/admin/overview'); closeAuthWithFocus(); }}
                    className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm hover:opacity-90 transition-opacity"
                  >
                    Temple Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => { quickSwitch('superadmin@templeos.in', '/super/overview'); closeAuthWithFocus(); }}
                    className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-secondary-container text-on-secondary-container text-label-sm hover:opacity-90 transition-opacity"
                  >
                    Super Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => { quickSwitch('devotee@templeos.in', '/website'); closeAuthWithFocus(); }}
                    className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-pill bg-tertiary-container text-on-tertiary-container text-label-sm hover:opacity-90 transition-opacity"
                  >
                    Devotee
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Global Search Modal (Ctrl+K) */}
      {searchOpen && !isSuper && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Global search"
          className="fixed inset-0 z-50 portal-overlay-backdrop flex items-start justify-center pt-16 sm:pt-24 p-4"
          onClick={closeSearchWithFocus}
        >
          <div
            className="portal-modal-panel w-full max-w-xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-border flex items-center gap-3">
              <span className="material-symbols-outlined text-[20px] text-primary shrink-0" aria-hidden="true">search</span>
              <input
                autoFocus
                type="text"
                aria-label="Global search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveSearchIdx((i) => Math.min(Math.max(0, flatSearchItems.length - 1), i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveSearchIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter' && flatSearchItems[activeSearchIdx]) {
                    e.preventDefault();
                    navigate(flatSearchItems[activeSearchIdx].to);
                    closeSearchWithFocus();
                    setGlobalSearch('');
                  }
                }}
                placeholder={t('header.search_placeholder')}
                className="flex-1 min-h-[44px] bg-transparent text-body-lg text-ink focus:outline-none"
              />
              <button
                type="button"
                onClick={closeSearchWithFocus}
                className="min-h-[44px] min-w-[44px] text-label-sm font-mono px-2.5 py-0.5 rounded border border-outline bg-surface-sandstone text-text-secondary"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto overscroll-contain p-2">
              {searchLoading ? (
                <div className="p-6 text-center text-body-md text-on-surface-variant">{t('common.loading')}</div>
              ) : !globalSearch.trim() ? (
                <div className="p-5 text-center text-body-md text-on-surface-variant">
                  Type a devotee name/phone, booking code, receipt no, pooja, festival, or staff name…
                </div>
              ) : flatSearchItems.length === 0 ? (
                <div className="p-6 text-center text-body-md text-on-surface-variant">{t('common.no_data')}</div>
              ) : (
                <div className="flex flex-col gap-1">
                  {flatSearchItems.map((item, idx) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        navigate(item.to);
                        setSearchOpen(false);
                        setGlobalSearch('');
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-md flex items-center justify-between gap-3 transition-colors ${
                        idx === activeSearchIdx
                          ? 'bg-primary-container text-on-primary-container'
                          : 'hover:bg-canvas text-ink'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="material-symbols-outlined text-[18px] text-primary shrink-0">{item.icon}</span>
                        <div className="min-w-0">
                          <div className="font-label text-label-md font-semibold truncate">{item.title}</div>
                          <div className="text-label-sm text-on-surface-variant truncate">{item.sub}</div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-pill bg-canvas border border-border text-label-sm text-muted shrink-0">
                        {item.group}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
