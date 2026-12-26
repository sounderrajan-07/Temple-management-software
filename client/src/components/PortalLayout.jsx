import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { useDensity } from '../context/DensityContext';
import { api } from '../api';

const TEMPLE_ADMIN_NAV = [
  { to: '/admin/overview', icon: 'dashboard', label: 'Overview', labelKey: 'nav.overview', group: 'daily', moduleKey: null },
  { to: '/admin/counter', icon: 'point_of_sale', label: 'Counter Booking', labelKey: 'nav.counter_pos', group: 'daily', moduleKey: 'counter' },
  { to: '/admin/bookings', icon: 'calendar_month', label: 'Booking Calendar', labelKey: 'nav.bookings', group: 'daily', moduleKey: 'bookings' },
  { to: '/admin/devotees', icon: 'diversity_3', label: 'Devotees', labelKey: 'nav.devotees', group: 'manage', moduleKey: 'devotees' },
  { to: '/admin/services', icon: 'local_fire_department', label: 'Poojas & Services', labelKey: 'nav.poojas_services', group: 'manage', moduleKey: 'services' },
  { to: '/admin/festivals', icon: 'celebration', label: 'Festivals & Events', labelKey: 'nav.festivals', group: 'manage', moduleKey: 'festivals' },
  { to: '/admin/priests-staff', icon: 'badge', label: 'Priests & Staff', group: 'manage', moduleKey: 'priest_staff' },
  { to: '/admin/annadhanam', icon: 'restaurant', label: 'Annadhanam', group: 'manage', moduleKey: 'annadhanam' },
  { to: '/admin/inventory', icon: 'inventory_2', label: 'Inventory & Assets', group: 'manage', moduleKey: 'inventory' },
  { to: '/admin/donations', icon: 'volunteer_activism', label: 'Donations', labelKey: 'nav.donations', group: 'finance', moduleKey: 'donations', permModule: 'Donations' },
  { to: '/admin/finance', icon: 'account_balance_wallet', label: 'Finance & Ledger', labelKey: 'nav.finance_ledger', group: 'finance', moduleKey: 'finance', permModule: 'Finance Ledger' },
  { to: '/admin/communications', icon: 'forum', label: 'Communication Hub', labelKey: 'nav.communications', group: 'communicate', moduleKey: 'communications', permModule: 'Communications' },
  { to: '/admin/website-manage', icon: 'language', label: 'Website & Mobile', group: 'communicate', moduleKey: 'website' },
  { to: '/admin/reports', icon: 'monitoring', label: 'Reports Centre', group: 'finance', moduleKey: null, permModule: 'Finance Ledger' },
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
  { to: '/super/overview', icon: 'dashboard', label: 'Platform Overview' },
  { to: '/super/temples', icon: 'temple_hindu', label: 'Temples' },
  { to: '/super/verification', icon: 'verified', label: 'Temple Verification' },
  { to: '/super/plans', icon: 'workspace_premium', label: 'Subscription Plans' },
  { to: '/super/subscriptions', icon: 'credit_score', label: 'Subscriptions' },
  { to: '/super/revenue', icon: 'monitoring', label: 'Revenue' },
  { to: '/super/users', icon: 'manage_accounts', label: 'Platform Users' },
  { to: '/super/tickets', icon: 'confirmation_number', label: 'Tickets' },
  { to: '/super/settings', icon: 'settings', label: 'Settings' },
  { to: '/super/audit', icon: 'fact_check', label: 'Audit Logs' },
];

const PLATFORM_ROLES = ['super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor'];

export default function PortalLayout({ children, darshan }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, login, logout, exitImpersonation } = useAuth();
  const { lang, setLang, t } = useI18n();
  const { density, toggleDensity } = useDensity();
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
  const [notifTab, setNotifTab] = useState('alerts');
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

  // Ctrl+K / Cmd+K global search shortcut
  useEffect(() => {
    if (isSuper) return;
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setShowQuickActions(false);
        setShowNotifs(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSuper]);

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

  const enabledMods = templeCfg?.enabled_modules;
  const filteredAdminNav = TEMPLE_ADMIN_NAV.map((item) => {
    if (item.to === '/admin/overview') {
      if (user?.role === 'counter_staff') return { ...item, to: '/admin/counter-home', label: 'Counter Home' };
      if (user?.role === 'priest') return { ...item, to: '/admin/priest-home', label: 'Sanctum Home' };
      if (user?.role === 'accountant') return { ...item, to: '/admin/accountant-home', label: 'Treasury Home' };
    }
    return item;
  }).filter((item) => {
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

  function routeForRole(role) {
    if (role === 'devotee') return '/mobile';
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
      <div className="min-h-screen bg-surface flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-md p-7 shadow-md flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-DEFAULT bg-primary flex items-center justify-center text-on-primary shadow-sm">
              <span className="material-symbols-outlined text-[24px]">temple_hindu</span>
            </div>
            <div>
              <h1 className="font-display text-headline-md text-on-surface leading-tight">
                {isSuper ? 'Super Admin Sign In' : 'TempleOS Staff Sign In'}
              </h1>
              <p className="text-label-sm text-on-surface-variant">
                {user
                  ? `Signed in as ${user.full_name} (${user.role.replace('_', ' ')}). Authorized role required.`
                  : 'Authorized account required to continue.'}
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-2.5 rounded bg-error-container text-on-error-container text-body-md">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="flex flex-col gap-3">
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                required
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                required
              />
            </div>
            {needs2Fa && (
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">2FA Authenticator Code</label>
                <input
                  type="text"
                  placeholder="6-digit TOTP"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline font-mono bg-surface-container-lowest"
                  required
                />
              </div>
            )}
            <button
              type="submit"
              className="mt-1 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg"
            >
              Sign In
            </button>
          </form>

          {user && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant text-label-md">
              <button
                type="button"
                onClick={() => navigate(user.role === 'devotee' ? '/mobile' : '/admin/overview')}
                className="text-primary-text hover:underline"
              >
                Go to My Portal
              </button>
              <button type="button" onClick={logout} className="text-error hover:underline">
                Sign Out
              </button>
            </div>
          )}

          {demoEnabled && (
            <div className="pt-3 border-t border-outline-variant">
              <div className="flex items-center justify-between mb-2">
                <span className="text-label-sm text-on-surface-variant">Quick Demo Login (Testing Mode)</span>
                <span className="px-2 py-0.5 rounded bg-status-pending-bg text-status-pending text-label-sm">Demo ON</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => quickSwitch('admin@kapaleeshwarar.org', '/admin/overview')}
                  className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-label-sm"
                >
                  Temple Admin
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('counter@kapaleeshwarar.org', '/admin/counter-home')}
                  className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-label-sm"
                >
                  Counter
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('priest@kapaleeshwarar.org', '/admin/priest-home')}
                  className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-label-sm"
                >
                  Priest
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('finance@kapaleeshwarar.org', '/admin/accountant-home')}
                  className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-label-sm"
                >
                  Accountant
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('superadmin@templeos.in', '/super/overview')}
                  className="px-2.5 py-1 rounded bg-secondary-container text-on-secondary-container text-label-sm"
                >
                  Super Admin
                </button>
                <button
                  type="button"
                  onClick={() => quickSwitch('devotee@templeos.in', '/mobile')}
                  className="px-2.5 py-1 rounded bg-tertiary-container text-on-tertiary-container text-label-sm"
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
    <div className="min-h-screen flex bg-surface">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:sticky lg:top-0 lg:h-screen inset-y-0 left-0 z-40 shrink-0 bg-surface-container-lowest border-r border-outline-variant flex flex-col justify-between transition-all duration-200 ${
          sidebarCollapsed ? 'w-64 lg:w-[76px]' : 'w-64 xl:w-[272px]'
        } ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="overflow-y-auto flex-1">
          <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-outline-variant">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-DEFAULT bg-primary flex items-center justify-center text-on-primary shrink-0 shadow-sm"
                style={!isSuper && templeCfg?.branding?.primary_color ? { backgroundColor: templeCfg.branding.primary_color } : undefined}
              >
                <span className="material-symbols-outlined text-[20px]">temple_hindu</span>
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="font-display text-title-lg text-on-surface leading-none truncate">TempleOS</div>
                  <div className="text-label-sm text-on-surface-variant font-label mt-0.5 truncate">
                    {isSuper ? 'Super Admin' : t('portal.temple_admin')}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              title={sidebarCollapsed ? t('header.expand_sidebar') : t('header.collapse_sidebar')}
              aria-label={sidebarCollapsed ? t('header.expand_sidebar') : t('header.collapse_sidebar')}
              className="hidden lg:inline-flex p-1.5 rounded-DEFAULT text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">
                {sidebarCollapsed ? 'left_panel_open' : 'left_panel_close'}
              </span>
            </button>
          </div>

          <nav className="p-2.5 flex flex-col gap-3 text-body-md">
            {isSuper ? (
              <div className="flex flex-col gap-0.5">
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setSidebarOpen(false)}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-3 py-2 rounded-DEFAULT transition-colors ${
                        isActive
                          ? 'bg-primary text-on-primary font-label font-semibold shadow-sm'
                          : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="material-symbols-outlined text-[18px] shrink-0">{item.icon}</span>
                      {!sidebarCollapsed && <span className="leading-snug break-words">{item.label}</span>}
                    </span>
                  </NavLink>
                ))}
              </div>
            ) : (
              NAV_GROUP_ORDER.map((grp) => {
                const groupItems = navItems.filter((i) => i.group === grp.key);
                if (!groupItems.length) return null;
                return (
                  <div key={grp.key} className="flex flex-col gap-0.5">
                    {!sidebarCollapsed && (
                      <div className="px-3 pb-1 text-label-sm font-label font-semibold uppercase tracking-wider text-on-surface-variant">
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
                          className={({ isActive }) =>
                            `flex items-center ${sidebarCollapsed ? 'lg:justify-center' : 'justify-between'} px-3 py-2 rounded-DEFAULT transition-colors ${
                              isActive
                                ? 'bg-primary text-on-primary font-label font-semibold shadow-sm'
                                : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                            }`
                          }
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <span className="material-symbols-outlined text-[19px] shrink-0">{item.icon}</span>
                            <span className={`${sidebarCollapsed ? 'lg:hidden' : ''} leading-snug break-words`}>
                              {label}
                            </span>
                          </span>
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
            <div className="mx-3 mt-2 mb-3 p-3 rounded-md bg-surface-container-low border border-outline-variant">
              <div className="text-label-sm font-label text-on-surface-variant uppercase tracking-wider mb-2">
                {isSuper ? 'Switch Portal' : t('header.switch_portal')}
              </div>
            <div className="grid grid-cols-1 gap-1.5 text-label-md">
              <button
                onClick={() => navigate('/admin/overview')}
                className={`text-left px-2.5 py-1.5 rounded-DEFAULT flex items-center gap-2 ${
                  !isSuper ? 'bg-primary text-on-primary font-semibold' : 'hover:bg-surface-container text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">temple_hindu</span>
                Temple Admin
              </button>
              <button
                onClick={() => navigate('/super/overview')}
                className={`text-left px-2.5 py-1.5 rounded-DEFAULT flex items-center gap-2 ${
                  isSuper ? 'bg-primary text-on-primary font-semibold' : 'hover:bg-surface-container text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">shield_person</span>
                Super Admin
              </button>
              <button
                onClick={() => navigate('/website')}
                className="text-left px-2.5 py-1.5 rounded-DEFAULT flex items-center gap-2 hover:bg-surface-container text-on-surface"
              >
                <span className="material-symbols-outlined text-[16px]">public</span>
                Public Temple Site
              </button>
              <button
                onClick={() => navigate('/mobile')}
                className="text-left px-2.5 py-1.5 rounded-DEFAULT flex items-center gap-2 hover:bg-surface-container text-on-surface"
              >
                <span className="material-symbols-outlined text-[16px]">smartphone</span>
                Devotee Mobile App
              </button>
            </div>
          </div>
          )}
        </div>

        {!sidebarCollapsed && (
          <div className="p-4 border-t border-outline-variant bg-surface-container-low">
            <div className="text-label-sm font-label text-on-surface-variant">Timezone &amp; Currency</div>
            <div className="text-label-md font-label text-on-surface mt-0.5">IST (UTC+5:30) • ₹ INR</div>
          </div>
        )}
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-surface-container-lowest border-b border-outline-variant px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-DEFAULT hover:bg-surface-container-low"
              aria-label="Open menu"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <img
              src={!isSuper && templeCfg?.branding?.logo_url ? templeCfg.branding.logo_url : '/images/asset_1.png'}
              alt={templeCfg?.name || 'TempleOS'}
              className="w-9 h-9 rounded-full object-cover border border-outline-variant shrink-0"
            />
            <div className="hidden sm:block min-w-0">
              <div className="text-title-md text-on-surface truncate">
                {isSuper ? 'Global Trust Network' : templeCfg?.name || 'Sri Kapaleeshwarar Temple'}
              </div>
              <div className="text-label-sm text-on-surface-variant truncate">
                {isSuper
                  ? 'Platform Governance & Verification'
                  : `${templeCfg ? `${templeCfg.city}, ${templeCfg.state}` : 'Mylapore, Chennai'} • ${(templeCfg?.branding?.language || 'en').toUpperCase()}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {!isSuper && user && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-DEFAULT border border-outline-variant bg-surface-container-low text-label-md text-on-surface-variant hover:bg-surface-container hover:text-on-surface shrink-0"
                title="Global Search (Ctrl+K)"
              >
                <span className="material-symbols-outlined text-[18px]">search</span>
                <span className="hidden md:inline max-w-[140px] 2xl:max-w-[220px] truncate">{t('common.search')}...</span>
                <kbd className="hidden lg:inline px-1.5 py-0.5 text-[10px] font-mono bg-surface-container-lowest border border-outline-variant rounded">
                  Ctrl+K
                </kbd>
              </button>
            )}

            {!isSuper && user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions((v) => !v);
                    setShowNotifs(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md font-semibold hover:bg-primary/90 shadow-sm shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]">bolt</span>
                  <span className="hidden sm:inline">Quick</span>
                </button>
                {showQuickActions && (
                  <div className="absolute right-0 top-full mt-2 w-60 bg-surface-container-lowest border border-outline-variant rounded-md shadow-popover z-40 py-1.5">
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
                        onClick={() => {
                          setShowQuickActions(false);
                          navigate(qa.to);
                        }}
                        className="w-full text-left px-3.5 py-2.5 text-label-md font-label text-on-surface hover:bg-primary-container/50 flex items-center gap-2.5"
                      >
                        <span className="material-symbols-outlined text-[18px] text-primary">{qa.icon}</span>
                        <span>{qa.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!isSuper && (
              <button
                type="button"
                onClick={toggleDensity}
                title={`${t('header.density')}: ${
                  density === 'compact' ? t('header.density_compact') : t('header.density_comfortable')
                }`}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-DEFAULT border border-outline-variant bg-surface-container-low text-label-sm font-label text-on-surface hover:bg-surface-container shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]">
                  {density === 'compact' ? 'table_rows' : 'view_agenda'}
                </span>
                <span className="hidden md:inline">
                  {density === 'compact' ? t('header.density_compact') : t('header.density_comfortable')}
                </span>
              </button>
            )}

            {!isSuper && (
              <div
                className="inline-flex items-center rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5 text-label-sm font-label shrink-0"
                role="group"
                aria-label={t('header.language')}
              >
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2 py-1 rounded-[4px] transition-colors ${
                    lang === 'en' ? 'bg-primary text-on-primary font-semibold' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ta')}
                  className={`px-2 py-1 rounded-[4px] transition-colors ${
                    lang === 'ta' ? 'bg-primary text-on-primary font-semibold' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  தமிழ்
                </button>
              </div>
            )}

            {!isSuper && user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowNotifs((v) => !v)}
                  aria-label={t('header.notifications')}
                  className="relative p-2 rounded-DEFAULT border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container"
                >
                  <span className="material-symbols-outlined text-[18px]">notifications</span>
                  {totalAlerts > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-error text-on-error text-[10px] font-label font-bold flex items-center justify-center shadow-sm">
                      {totalAlerts}
                    </span>
                  )}
                </button>
                {showNotifs && (
                  <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-surface-container-lowest border border-outline-variant rounded-md shadow-popover z-40 overflow-hidden flex flex-col max-h-[75vh]">
                    <div className="px-3.5 py-2.5 border-b border-outline-variant flex items-center justify-between gap-2 bg-surface-container-low">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setNotifTab('alerts')}
                          className={`px-2.5 py-1 rounded-DEFAULT text-label-md font-label font-semibold ${
                            notifTab === 'alerts' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          {t('header.notifications')} ({totalAlerts})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifTab('prefs')}
                          className={`px-2.5 py-1 rounded-DEFAULT text-label-md font-label font-semibold ${
                            notifTab === 'prefs' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          Preferences
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowNotifs(false)}
                        className="text-on-surface-variant hover:text-on-surface"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    </div>

                    {notifTab === 'alerts' ? (
                      <div className="p-3 overflow-y-auto flex flex-col gap-2">
                        {totalAlerts > 0 && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={markAllNotifsRead}
                              className="text-label-sm font-label text-primary hover:underline"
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
                              className={`text-left p-2.5 rounded-DEFAULT border transition-colors flex flex-col gap-0.5 ${
                                n.is_read
                                  ? 'bg-surface-container-lowest border-outline-variant text-on-surface-variant'
                                  : 'bg-primary-container/50 border-primary/30 text-on-surface'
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
                      <div className="p-3.5 flex flex-col gap-2.5 text-body-md">
                        {[
                          ['new_booking', 'New Bookings'],
                          ['payment', 'Payments & Donations'],
                          ['query', 'Devotee Queries'],
                          ['low_stock', 'Low Inventory Alerts'],
                          ['approval', 'Approvals Needed'],
                        ].map(([k, lbl]) => {
                          const checked = notifData.prefs ? notifData.prefs[k] !== false : true;
                          return (
                            <label key={k} className="flex items-center justify-between gap-2 cursor-pointer">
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

            {darshan && (
              <button
                onClick={() => navigate('/admin/communications')}
                className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-status-live-bg text-status-live text-label-md font-label font-semibold border border-status-live/30"
                title="Click to update Live Darshan status"
              >
                <span className="w-2 h-2 rounded-full bg-status-live animate-pulse" />
                <span>{t('status.live')}: {darshan.darshan_status}</span>
                <span className="font-mono text-xs">({darshan.queue_wait_mins}m)</span>
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <div className="hidden sm:block text-right">
                  <div className="text-label-md text-on-surface">{user.full_name}</div>
                  <div className="text-label-sm text-on-surface-variant capitalize">{user.role.replace('_', ' ')}</div>
                </div>
                <button
                  onClick={logout}
                  className="px-3 py-1.5 rounded-DEFAULT border border-outline text-label-md hover:bg-surface-container-low"
                >
                  {isSuper ? 'Sign Out' : t('header.sign_out')}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="px-3.5 py-1.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md hover:opacity-90"
              >
                {isSuper ? 'Sign In' : t('header.sign_in')}
              </button>
            )}
          </div>
        </header>

        {!isSuper && platformCfg?.maintenance_mode && (
          <div className="bg-status-pending-bg text-status-pending border-b border-status-pending/30 px-4 lg:px-6 py-2.5 text-label-md flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">engineering</span>
            <span><strong>Maintenance Notice:</strong> {platformCfg.maintenance_banner}</span>
          </div>
        )}

        {!isSuper && platformCfg?.announcement_banner?.enabled && platformCfg.announcement_banner.text && dismissedAnn !== platformCfg.announcement_banner.text && (
          <div className="bg-tertiary-container text-on-tertiary-container border-b border-tertiary/30 px-4 lg:px-6 py-2.5 text-label-md flex items-center justify-between gap-2">
            <span>{platformCfg.announcement_banner.text}</span>
            {platformCfg.announcement_banner.dismissible && (
              <button
                onClick={() => {
                  localStorage.setItem('templeos_ann_dismissed', platformCfg.announcement_banner.text);
                  setDismissedAnn(platformCfg.announcement_banner.text);
                }}
                className="font-bold"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {user?.impersonated_by && (
          <div className="bg-secondary text-on-secondary px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-label-md">
            <span>
              <strong>Support session by {user.impersonated_by.email}</strong> — actions are logged (Reason: {user.impersonation_reason})
            </span>
            <button
              onClick={() => {
                exitImpersonation();
                navigate('/super/temples');
              }}
              className="px-3 py-1 rounded bg-white text-secondary font-label text-label-sm"
            >
              Exit Support Session
            </button>
          </div>
        )}

        <main className="w-full p-4 sm:p-6 lg:p-8 xl:px-10 2xl:px-12 flex-1 flex flex-col">
          {!user ? (
            <div className="flex-1 flex items-center justify-center py-8">
              <div className="max-w-lg w-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 shadow-sm text-center flex flex-col items-center gap-3">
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
                  onClick={() => setShowAuthModal(true)}
                  className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
                >
                  Open Sign In
                </button>
                <button
                  onClick={() =>
                    quickSwitch(isSuper ? 'superadmin@templeos.in' : 'admin@kapaleeshwarar.org')
                  }
                  className="px-4 py-2 rounded-DEFAULT border border-outline bg-surface-container-low font-label text-label-md"
                >
                  Demo {isSuper ? 'Super Admin' : 'Temple Admin'} Login
                </button>
              </div>
              </div>
            </div>
          ) : isSuper && !PLATFORM_ROLES.includes(user.role) ? (
            <div className="flex-1 flex items-center justify-center py-8">
              <div className="max-w-lg w-full bg-surface-container-lowest border border-error/30 rounded-md p-6 sm:p-8 shadow-sm text-center flex flex-col items-center gap-3">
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
                  className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
                >
                  Go to Temple Admin
                </button>
                <button
                  onClick={() => setShowAuthModal(true)}
                  className="px-4 py-2 rounded-DEFAULT border border-outline font-label text-label-md"
                >
                  Switch Account
                </button>
              </div>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Sign In Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-headline-md text-on-surface">Sign In to TempleOS</h2>
              <button onClick={() => setShowAuthModal(false)} className="p-1 rounded hover:bg-surface-container-low">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            {authError && (
              <div className="mb-3 p-2.5 rounded bg-error-container text-on-error-container text-body-md">
                {authError}
              </div>
            )}
            <form onSubmit={handleLogin} className="flex flex-col gap-3">
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                  required
                />
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                  required
                />
              </div>
              {needs2Fa && (
                <div>
                  <label className="block text-label-md text-on-surface-variant mb-1">2FA Authenticator Code</label>
                  <input
                    type="text"
                    placeholder="6-digit TOTP"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-DEFAULT border border-outline font-mono bg-surface-container-lowest"
                    required
                  />
                </div>
              )}
              <button
                type="submit"
                className="mt-2 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg"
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
                    onClick={() => { quickSwitch('admin@kapaleeshwarar.org', '/admin/overview'); setShowAuthModal(false); }}
                    className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-label-sm"
                  >
                    Temple Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => { quickSwitch('superadmin@templeos.in', '/super/overview'); setShowAuthModal(false); }}
                    className="px-2.5 py-1 rounded bg-secondary-container text-on-secondary-container text-label-sm"
                  >
                    Super Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => { quickSwitch('devotee@templeos.in', '/mobile'); setShowAuthModal(false); }}
                    className="px-2.5 py-1 rounded bg-tertiary-container text-on-tertiary-container text-label-sm"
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
          className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-16 sm:pt-24 p-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-popover w-full max-w-xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-outline-variant flex items-center gap-3">
              <span className="material-symbols-outlined text-[20px] text-primary">search</span>
              <input
                autoFocus
                type="text"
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
                    setSearchOpen(false);
                    setGlobalSearch('');
                  }
                }}
                placeholder={t('header.search_placeholder')}
                className="flex-1 bg-transparent text-body-lg text-on-surface focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-label-sm font-mono px-2 py-0.5 rounded border border-outline-variant text-on-surface-variant"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-2">
              {searchLoading ? (
                <div className="p-6 text-center text-body-md text-on-surface-variant">{t('common.loading')}</div>
              ) : !globalSearch.trim() ? (
                <div className="p-5 text-center text-body-md text-on-surface-variant">
                  Type a devotee name/phone, booking code, receipt no, pooja, festival, or staff name...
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
                      className={`w-full text-left px-3 py-2.5 rounded-DEFAULT flex items-center justify-between gap-3 ${
                        idx === activeSearchIdx
                          ? 'bg-primary-container text-on-primary-container'
                          : 'hover:bg-surface-container-low text-on-surface'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="material-symbols-outlined text-[18px] text-primary shrink-0">{item.icon}</span>
                        <div className="min-w-0">
                          <div className="font-label text-label-md font-semibold truncate">{item.title}</div>
                          <div className="text-label-sm text-on-surface-variant truncate">{item.sub}</div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-surface-container text-label-sm text-on-surface-variant shrink-0">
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
