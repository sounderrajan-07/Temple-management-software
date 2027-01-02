import React, { useEffect, useId, useRef } from 'react';
import { useI18n } from '../../context/I18nContext';
import { useKovilTheme } from '../../context/KovilThemeContext';
import { createKovilTranslator } from '../../data/kovilTranslations';
import Icon from './Icon';

const AVAILABILITY_TONE = {
  available: 'status-pill-success',
  limited: 'status-pill-warning',
  soldOut: 'status-pill-danger',
  festivalOnly: 'status-pill-primary',
  pending: 'status-pill-neutral',
};

const AVAILABILITY_ICON = {
  available: 'check',
  limited: 'alert',
  soldOut: 'x',
  festivalOnly: 'sparkles',
  pending: 'clock',
};

export function AvailabilityBadge({ state = 'available', label, className = '' }) {
  const { lang } = useI18n();
  const tk = createKovilTranslator(lang);
  const normalized = AVAILABILITY_TONE[state] ? state : 'pending';
  const text = label || tk(`availability.${normalized}`);

  return (
    <span className={`status-pill ${AVAILABILITY_TONE[normalized]} ${className}`}>
      <Icon name={AVAILABILITY_ICON[normalized]} size={14} strokeWidth={2} />
      <span>{text}</span>
    </span>
  );
}

const STATUS_TONE = {
  confirmed: 'status-pill-success',
  completed: 'status-pill-success',
  pending: 'status-pill-warning',
  waitlist: 'status-pill-primary',
  cancelled: 'status-pill-danger',
  failed: 'status-pill-danger',
  no_show: 'status-pill-neutral',
  refunded: 'status-pill-neutral',
};

export function StatusBadge({ status = 'pending', label, className = '' }) {
  const { lang } = useI18n();
  const tk = createKovilTranslator(lang);
  const key = String(status || 'pending').toLowerCase();
  const tone = STATUS_TONE[key] || 'status-pill-neutral';
  const text = label || tk(`status.${key}`, String(status || '').replace(/_/g, ' '));

  return (
    <span className={`status-pill ${tone} ${className}`}>
      <span>{text}</span>
    </span>
  );
}

export function Skeleton({ width = '100%', height = 16, radius = 8, className = '', style = {} }) {
  return (
    <span
      className={`skeleton ${className}`}
      style={{ width, height, borderRadius: radius, ...style }}
      aria-hidden="true"
    />
  );
}

export function CardSkeleton({ rows = 3, className = '' }) {
  return (
    <div className={`temple-card ${className}`} aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Skeleton width="42%" height={18} />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} width={i === rows - 1 ? '68%' : '100%'} height={14} />
      ))}
    </div>
  );
}

export function StatePanel({
  variant = 'empty',
  icon,
  title,
  body,
  actionLabel,
  onAction,
  actionTo,
  className = '',
}) {
  const { lang } = useI18n();
  const tk = createKovilTranslator(lang);

  const defaultIcon = variant === 'error' ? 'alert' : variant === 'loading' ? 'clock' : 'sparkles';
  const defaultTitle =
    variant === 'error'
      ? tk('state.error_title')
      : variant === 'loading'
      ? tk('state.loading_title')
      : tk('state.empty_title');
  const defaultBody =
    variant === 'error' ? tk('state.error_body') : variant === 'loading' ? tk('common.loading') : tk('state.empty_body');

  return (
    <div
      className={`state-panel ${className}`}
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
    >
      <div className="state-icon" aria-hidden="true">
        <Icon name={icon || defaultIcon} size={26} />
      </div>
      <h2 className="font-display" style={{ fontSize: '1.35rem', margin: 0, color: 'var(--ink)' }}>
        {title || defaultTitle}
      </h2>
      {(body || defaultBody) && (
        <p style={{ margin: 0, color: 'var(--muted)', maxWidth: '48ch' }}>{body || defaultBody}</p>
      )}
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="btn btn-primary btn-pill" style={{ marginTop: 4 }}>
          <Icon name={variant === 'error' ? 'refresh' : 'chevron-right'} size={18} />
          <span>{actionLabel}</span>
        </button>
      )}
      {actionLabel && !onAction && actionTo && (
        <a href={actionTo} className="btn btn-primary btn-pill" style={{ marginTop: 4 }}>
          <span>{actionLabel}</span>
        </a>
      )}
    </div>
  );
}

/**
 * Accessible confirmation modal built on native <dialog>.
 * Opens focus on the safe Cancel/Keep button, closes on Escape or backdrop click,
 * and restores focus to the trigger element when dismissed.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  tone = 'warning',
  icon = 'alert',
  loading = false,
  onConfirm,
  onCancel,
  children = null,
}) {
  const { lang } = useI18n();
  const tk = createKovilTranslator(lang);
  const dialogRef = useRef(null);
  const cancelBtnRef = useRef(null);
  const lastFocusedRef = useRef(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open) {
      lastFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        cancelBtnRef.current?.focus();
      });
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
      lastFocusedRef.current?.focus?.();
      lastFocusedRef.current = null;
    }

    return () => {
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      }
    };
  }, [open]);

  function handleNativeCancel(e) {
    e.preventDefault();
    if (!loading) onCancel?.();
  }

  function handleBackdropClick(e) {
    if (e.target === dialogRef.current && !loading) {
      onCancel?.();
    }
  }

  const confirmBtnClass = tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary';

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby={titleId}
      aria-describedby={body ? descId : undefined}
      onCancel={handleNativeCancel}
      onClick={handleBackdropClick}
    >
      <div className="modal-body">
        <div className="modal-icon" aria-hidden="true">
          <Icon name={icon} size={24} />
        </div>
        <h2 id={titleId} className="font-display" style={{ fontSize: '1.35rem', margin: 0, color: 'var(--ink)' }}>
          {title}
        </h2>
        {body && (
          <p id={descId} style={{ margin: 0, color: 'var(--muted)', lineHeight: 1.55 }}>
            {body}
          </p>
        )}
        {children}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            onClick={onCancel}
          >
            {cancelLabel || tk('common.keep')}
          </button>
          <button
            type="button"
            className={confirmBtnClass}
            disabled={loading}
            onClick={onConfirm}
          >
            {loading ? tk('common.loading') : confirmLabel || tk('common.confirm')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * Bilingual EN/TA pill toggle wired directly to existing I18nContext (templeos_lang).
 */
export function LanguageToggle({ className = '' }) {
  const { lang, setLang } = useI18n();
  const tk = createKovilTranslator(lang);

  return (
    <div className={`lang-toggle ${className}`} role="group" aria-label={tk('a11y.language_switcher')}>
      <button
        type="button"
        className="lang-option"
        aria-pressed={lang === 'en'}
        onClick={() => setLang('en')}
      >
        {tk('header.lang_en')}
      </button>
      <button
        type="button"
        className="lang-option"
        aria-pressed={lang === 'ta'}
        onClick={() => setLang('ta')}
      >
        {tk('header.lang_ta')}
      </button>
    </div>
  );
}

/**
 * Sandal / Temple Night theme toggle wired to KovilThemeContext (templeos_public_theme).
 * Supports compact icon-button mode or labeled choice mode for Profile settings.
 */
export function ThemeToggle({ compact = true, className = '' }) {
  const { lang } = useI18n();
  const { theme, toggleTheme, setTheme, isNight } = useKovilTheme();
  const tk = createKovilTranslator(lang);

  if (!compact) {
    return (
      <div className={`choice-grid ${className}`} role="group" aria-label={tk('a11y.theme_switcher')}>
        <button
          type="button"
          className="choice-card"
          aria-pressed={theme === 'sandal'}
          onClick={() => setTheme('sandal')}
        >
          <Icon name="sun" size={20} />
          <span>{tk('theme.sandal')}</span>
        </button>
        <button
          type="button"
          className="choice-card"
          aria-pressed={theme === 'night'}
          onClick={() => setTheme('night')}
        >
          <Icon name="moon" size={20} />
          <span>{tk('theme.night')}</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`btn btn-secondary btn-pill ${className}`}
      style={{ minWidth: 44, padding: '0 12px' }}
      aria-label={isNight ? tk('theme.switch_to_sandal') : tk('theme.switch_to_night')}
      title={isNight ? tk('theme.sandal') : tk('theme.night')}
    >
      <Icon name={isNight ? 'sun' : 'moon'} size={18} />
    </button>
  );
}
