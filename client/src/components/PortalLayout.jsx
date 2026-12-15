import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const TEMPLE_ADMIN_NAV = [
  { to: '/admin/overview', icon: 'dashboard', label: 'Overview' },
  { to: '/admin/devotees', icon: 'diversity_3', label: 'Devotees' },
  { to: '/admin/services', icon: 'local_fire_department', label: 'Poojas & Services' },
  { to: '/admin/counter', icon: 'point_of_sale', label: 'Fast Counter Booking' },
  { to: '/admin/bookings', icon: 'calendar_month', label: 'Booking Calendar' },
  { to: '/admin/finance', icon: 'account_balance_wallet', label: 'Finance & Ledger' },
  { to: '/admin/festivals', icon: 'celebration', label: 'Festivals & Events' },
  { to: '/admin/communications', icon: 'forum', label: 'Communication Hub', badge: 'NEW' },
  { to: '/admin/roles', icon: 'admin_panel_settings', label: 'Roles & RBAC' },
];

const SUPER_ADMIN_NAV = [
  { to: '/super/overview', icon: 'dashboard', label: 'Platform Overview' },
  { to: '/super/verification', icon: 'verified', label: 'Temple Verification' },
  { to: '/super/plans', icon: 'workspace_premium', label: 'Subscription Plans' },
];

export default function PortalLayout({ children, darshan }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, login, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [email, setEmail] = useState('admin@kapaleeshwarar.org');
  const [password, setPassword] = useState('Temple@123');
  const [authError, setAuthError] = useState('');

  const isSuper = location.pathname.startsWith('/super');
  const navItems = isSuper ? SUPER_ADMIN_NAV : TEMPLE_ADMIN_NAV;

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError('');
    try {
      await login(email, password);
      setShowAuthModal(false);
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
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 shrink-0 bg-surface-container-lowest border-r border-outline-variant flex flex-col justify-between transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="h-16 px-5 flex items-center gap-3 border-b border-outline-variant">
            <div className="w-9 h-9 rounded-DEFAULT bg-primary flex items-center justify-center text-on-primary shrink-0">
              <span className="material-symbols-outlined text-[20px]">temple_hindu</span>
            </div>
            <div className="min-w-0">
              <div className="font-display text-title-lg text-on-surface leading-none">TempleOS</div>
              <div className="text-label-sm text-on-surface-variant font-label mt-0.5">
                {isSuper ? 'Super Admin' : 'Temple Admin'}
              </div>
            </div>
          </div>

          <nav className="p-3 flex flex-col gap-0.5 text-body-md">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2 rounded-DEFAULT transition-colors ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container font-label text-label-md'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                {item.badge && (
                  <span className="px-1.5 py-0.5 text-[10px] font-label rounded-full bg-secondary text-on-secondary">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          {/* Portal Switcher */}
          <div className="mx-3 mt-3 p-3 rounded-md bg-surface-container-low border border-outline-variant">
            <div className="text-label-sm font-label text-on-surface-variant uppercase tracking-wider mb-2">
              Switch Portal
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
        </div>

        <div className="p-4 border-t border-outline-variant bg-surface-container-low">
          <div className="text-label-sm font-label text-on-surface-variant">Timezone &amp; Currency</div>
          <div className="text-label-md font-label text-on-surface mt-0.5">IST (UTC+5:30) • ₹ INR</div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-surface-container-lowest border-b border-outline-variant px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-DEFAULT hover:bg-surface-container-low"
              aria-label="Open menu"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <img
              src="/images/asset_1.png"
              alt="Sri Kapaleeshwarar Temple"
              className="w-9 h-9 rounded-full object-cover border border-outline-variant shrink-0"
            />
            <div className="min-w-0">
              <div className="text-title-md text-on-surface truncate">
                {isSuper ? 'Global Trust Network' : 'Sri Kapaleeshwarar Temple'}
              </div>
              <div className="text-label-sm text-on-surface-variant truncate">
                {isSuper ? 'Platform Governance & Verification' : 'Mylapore, Chennai • Live PostgreSQL'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {darshan && (
              <button
                onClick={() => navigate('/admin/communications')}
                className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-status-confirmed-bg text-status-confirmed text-label-md border border-status-confirmed/20"
                title="Click to update Live Darshan status"
              >
                <span className="w-2 h-2 rounded-full bg-status-confirmed animate-pulse" />
                <span>{darshan.darshan_status}</span>
                <span className="font-mono text-xs">({darshan.queue_wait_mins}m wait)</span>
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
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="px-3.5 py-1.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md hover:opacity-90"
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="p-4 lg:p-6 flex-1">{children}</main>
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
              <button
                type="submit"
                className="mt-2 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg"
              >
                Sign In
              </button>
            </form>
            <div className="mt-4 pt-4 border-t border-outline-variant">
              <div className="text-label-sm text-on-surface-variant mb-2">Quick Demo Login (Password: Temple@123)</div>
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
          </div>
        </div>
      )}
    </div>
  );
}
