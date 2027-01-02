import React, { useEffect, useMemo, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useI18n } from '../../context/I18nContext';
import { useKovilTheme } from '../../context/KovilThemeContext';
import { getKovilNavItems } from '../../lib/kovilNav';
import { createKovilTranslator } from '../../data/kovilTranslations';
import Brand from './Brand';
import Icon from './Icon';
import { LanguageToggle } from './Bits';

function isNavItemActive(item, pathname) {
  if (pathname === item.to) return true;
  if (Array.isArray(item.matchPrefixes)) {
    return item.matchPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`) || (prefix.endsWith('/') && pathname.startsWith(prefix)));
  }
  return false;
}

/**
 * Persistent Kovil Seva shell with fixed left .app-sidebar (72 / 92 / 220px)
 * at all widths, sticky translucent header (no nav links), focus-managed main,
 * and desktop-only maroon footer.
 *
 * Activates Sandal / Temple Night via html[data-theme] on mount and restores
 * 'sacred-ivory' on unmount so admin/super routes never inherit Kovil styles.
 */
export default function KovilLayout({
  children,
  temple = null,
  slug = null,
  navItems = null,
  bookSevaTo = null,
  showHeaderCta = true,
  headerExtra = null,
}) {
  const { pathname } = useLocation();
  const { lang } = useI18n();
  const { theme, applyThemeToDocument } = useKovilTheme();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);
  const mainRef = useRef(null);
  const didMountRef = useRef(false);

  // Remember whatever data-theme attribute (value or absence) existed before
  // mount and restore it verbatim on unmount.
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

  // Scope Sandal / Temple Night strictly while KovilLayout is mounted.
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme, applyThemeToDocument]);

  // Scroll to top & move focus to main landmark on route pathname change.
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  const items = navItems || getKovilNavItems(slug);
  const brandName = (lang === 'ta' && temple?.name_local) ? temple.name_local : (temple?.name || tk('brand.platform'));
  const brandSubtitle = temple?.city
    ? [temple.city, temple.state].filter(Boolean).join(', ')
    : tk('brand.subtitle');

  const homeTo = slug ? `/website/${encodeURIComponent(slug)}` : '/website';
  const defaultBookSevaTo =
    slug && slug !== 'kapaleeshwarar' ? `/sevas?temple=${encodeURIComponent(slug)}` : '/sevas';
  const resolvedBookSevaTo = bookSevaTo || defaultBookSevaTo;

  return (
    <div className="kovil-shell">
      <a href="#kovil-main" className="skip-link">
        {tk('a11y.skip_to_main')}
      </a>

      {/* Persistent Left Rail — 72px phone / 92px tablet / 220px desktop */}
      <aside className="app-sidebar">
        <div className="app-sidebar-brand">
          <Brand to={homeTo} name={brandName} subtitle={brandSubtitle} variant="sidebar" />
        </div>

        <nav className="app-sidebar-nav" aria-label={tk('a11y.primary_nav')}>
          {items.map((item) => {
            const active = isNavItemActive(item, pathname);
            const label = item.label || tk(item.labelKey);
            return (
              <Link
                key={item.id}
                to={item.to}
                className={`sidebar-link${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={label}
              >
                <span className="sidebar-link-icon" aria-hidden="true">
                  <Icon name={item.icon} size={20} strokeWidth={active ? 2 : 1.75} />
                </span>
                <span className="sidebar-link-label">{label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Main Column */}
      <div className="kovil-body">
        <header className="app-header">
          <div className="app-header-brand">
            <Brand to={homeTo} name={brandName} subtitle={brandSubtitle} variant="header" />
          </div>

          <div className="app-header-actions">
            {headerExtra}
            <LanguageToggle />
            {showHeaderCta && (
              <Link to={resolvedBookSevaTo} className="btn btn-primary btn-pill app-header-cta">
                <Icon name="flame" size={18} />
                <span>{tk('header.book_seva')}</span>
              </Link>
            )}
          </div>
        </header>

        <main id="kovil-main" ref={mainRef} tabIndex={-1} className="kovil-main">
          {children}
        </main>

        {/* Desktop-only Maroon Footer (renders temple metadata from props only) */}
        <footer className="site-footer">
          <div className="site-footer-inner">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 32, flexWrap: 'wrap' }}>
              <div style={{ maxWidth: 420 }}>
                <div className="font-display" style={{ fontSize: '1.35rem', fontWeight: 600, color: '#fff8e7' }}>
                  {brandName}
                </div>
                {temple && (temple.address || temple.city || temple.state) && (
                  <p style={{ margin: '8px 0 0', color: '#ffe8c2', fontSize: '0.92rem' }}>
                    {[temple.address, temple.city, temple.state, temple.pincode].filter(Boolean).join(', ')}
                  </p>
                )}
                {temple?.timings && (
                  <p style={{ margin: '6px 0 0', color: '#ffe8c2', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Icon name="clock" size={16} />
                    <span>
                      {tk('footer.timings_label')}: {temple.timings}
                    </span>
                  </p>
                )}
                {temple?.phone && (
                  <p style={{ margin: '6px 0 0', color: '#ffe8c2', fontSize: '0.9rem' }}>
                    <a href={`tel:${String(temple.phone).replace(/[^\d+]/g, '')}`}>{temple.phone}</a>
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#ffb400', fontWeight: 600, marginBottom: 4 }}>
                  {tk('footer.portal_links')}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
                  {items.map((item) => (
                    <Link key={item.id} to={item.to}>
                      {item.label || tk(item.labelKey)}
                    </Link>
                  ))}
                  <Link to="/mobile">{tk('footer.legacy_mobile')}</Link>
                  <Link to="/admin/overview">{tk('footer.admin_portal')}</Link>
                </div>
              </div>
            </div>

            <div style={{ borderTop: '1px solid rgba(255, 180, 0, 0.25)', paddingTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', color: '#f2d9b8' }}>
              <span>{tk('footer.powered_by')}</span>
              {temple?.deity && <span>{temple.deity}</span>}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
