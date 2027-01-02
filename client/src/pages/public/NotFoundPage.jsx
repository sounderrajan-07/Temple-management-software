import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';

const PLATFORM_ROLES = [
  'super_admin',
  'platform_admin',
  'support_executive',
  'platform_finance',
  'read_only_auditor',
];

function getPortalHomePath(user) {
  if (!user) return null;
  if (user.role === 'devotee') return '/website';
  if (user.role === 'counter_staff') return '/admin/counter-home';
  if (user.role === 'priest') return '/admin/priest-home';
  if (user.role === 'accountant') return '/admin/accountant-home';
  if (PLATFORM_ROLES.includes(user.role)) return '/super/overview';
  return '/admin/overview';
}

export default function NotFoundPage() {
  const { user } = useAuth();
  const { lang, setLang } = useI18n();
  const isTa = lang === 'ta';
  const portalHome = getPortalHomePath(user);

  return (
    <main
      className="min-h-screen bg-bg text-ink flex items-center justify-center px-4 py-12"
      aria-labelledby="not-found-heading"
    >
      <section className="w-full max-w-lg bg-surface border border-border rounded-lg shadow-card p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center px-2.5 py-1 rounded-pill bg-primary-container text-on-primary-container font-mono text-label-md font-semibold tabular-nums">
            404
          </span>
          <button
            type="button"
            onClick={() => setLang(isTa ? 'en' : 'ta')}
            className="min-h-[44px] sm:min-h-[36px] px-3 py-1 rounded-DEFAULT border border-outline text-label-md font-label text-ink hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            aria-label={isTa ? 'Switch language to English' : 'மொழியை தமிழுக்கு மாற்று'}
          >
            {isTa ? 'EN' : 'தமிழ்'}
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <h1
            id="not-found-heading"
            className="font-display text-headline-lg text-ink"
          >
            {isTa ? 'பக்கம் கிடைக்கவில்லை' : 'Page not found'}
          </h1>
          <p className="text-body-md text-muted leading-relaxed">
            {isTa
              ? 'நீங்கள் தேடும் முகவரி இல்லை அல்லது மாற்றப்பட்டிருக்கலாம். முகப்புப் பக்கத்திற்குச் செல்லவும்.'
              : 'The page you are looking for does not exist or may have been moved. Use the links below to get back.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-3 pt-1">
          <Link
            to="/"
            className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-DEFAULT bg-primary text-on-dark font-label text-label-lg hover:bg-primary-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2"
          >
            {isTa ? 'முகப்புப் பக்கம்' : 'Go to Home'}
          </Link>
          {portalHome && (
            <Link
              to={portalHome}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-DEFAULT border border-outline bg-surface text-ink font-label text-label-lg hover:bg-surface-container-low transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2"
            >
              {isTa ? 'போர்டல் முகப்பு' : 'Open Portal Home'}
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
