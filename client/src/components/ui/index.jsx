import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { STATUS_STYLES, TOKENS } from '../../styles/tokens';
import { useDensity } from '../../context/DensityContext';
import { useI18n } from '../../context/I18nContext';

export function AnimatedNumber({ value, formatter }) {
  const num = Number(value) || 0;
  const [display, setDisplay] = useState(num);

  useEffect(() => {
    const start = display;
    const diff = num - start;
    if (diff === 0) return;
    const duration = 380;
    const startTime = performance.now();
    let raf = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + diff * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [num]);

  return <span>{formatter ? formatter(display) : display.toLocaleString('en-IN')}</span>;
}

export function SkeletonCard({ rows = 3 }) {
  return (
    <div className="rounded-md border border-outline-variant bg-surface-container-lowest p-4 flex flex-col gap-3">
      <div className="h-4 w-1/3 rounded skeleton-shimmer" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-8 w-full rounded skeleton-shimmer" />
      ))}
    </div>
  );
}

export function EmptyState({
  title = 'No records yet',
  titleTa = 'பதிவுகள் இல்லை',
  description = 'Get started by adding your first entry.',
  actionLabel,
  onAction,
  icon = 'temple_hindu',
}) {
  return (
    <div className="p-8 text-center flex flex-col items-center gap-3 bg-surface-container-low/50 rounded-md border border-dashed border-outline">
      <div className="w-14 h-14 rounded-full bg-primary-container text-primary flex items-center justify-center shadow-sm">
        <span className="material-symbols-outlined text-[28px]">{icon}</span>
      </div>
      <div>
        <div className="font-display text-title-lg text-on-surface">{title}</div>
        {titleTa && <div className="text-label-sm text-primary-text font-medium">{titleTa}</div>}
        <p className="text-body-md text-on-surface-variant mt-1 max-w-md mx-auto">{description}</p>
      </div>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" icon="add" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function PanchangamCard({ panchangam, compact = false }) {
  const { lang } = useI18n();
  if (!panchangam) return null;
  const pick = (obj) => (lang === 'ta' && obj?.ta ? obj.ta : obj?.en || '');
  return (
    <div className="rounded-md border border-tertiary/40 bg-gradient-to-br from-surface-container-lowest to-tertiary-container/35 p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-DEFAULT bg-tertiary-container text-on-tertiary-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[18px]">wb_twilight</span>
          </span>
          <div>
            <div className="font-title text-title-md text-on-surface">
              {lang === 'ta' ? 'இன்றைய பஞ்சாங்கம்' : "Today's Panchangam"}
            </div>
            <div className="text-label-sm text-on-surface-variant">
              {panchangam.date} • {pick(panchangam.weekday)} • {panchangam.city}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(panchangam.auspicious || []).slice(0, 2).map((a, i) => (
            <span key={i} className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-label-sm font-label">
              {pick(a)}
            </span>
          ))}
        </div>
      </div>

      <div className={`grid ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'} gap-2.5 text-body-md`}>
        <div className="p-2.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
          <div className="text-label-sm text-on-surface-variant">{lang === 'ta' ? 'திதி' : 'Tithi'}</div>
          <div className="font-semibold text-on-surface text-label-md mt-0.5">{pick(panchangam.tithi)}</div>
        </div>
        <div className="p-2.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
          <div className="text-label-sm text-on-surface-variant">{lang === 'ta' ? 'நட்சத்திரம்' : 'Nakshatra'}</div>
          <div className="font-semibold text-on-surface text-label-md mt-0.5">{pick(panchangam.nakshatra)}</div>
        </div>
        <div className="p-2.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
          <div className="text-label-sm text-on-surface-variant">{lang === 'ta' ? 'ராகு காலம்' : 'Rahu Kalam'}</div>
          <div className="font-mono text-label-md text-error font-semibold mt-0.5">{panchangam.rahu_kalam}</div>
        </div>
        <div className="p-2.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
          <div className="text-label-sm text-on-surface-variant">{lang === 'ta' ? 'சூரிய உதயம் / அஸ்தமனம்' : 'Sun Rise / Set'}</div>
          <div className="font-mono text-label-sm text-on-surface mt-0.5">{panchangam.sunrise} / {panchangam.sunset}</div>
        </div>
        {!compact && (
          <>
            <div className="p-2.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
              <div className="text-label-sm text-on-surface-variant">{lang === 'ta' ? 'எமகண்டம்' : 'Yamagandam'}</div>
              <div className="font-mono text-label-sm text-on-surface mt-0.5">{panchangam.yamagandam}</div>
            </div>
            <div className="p-2.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
              <div className="text-label-sm text-on-surface-variant">{lang === 'ta' ? 'குளிகை' : 'Kuligai'}</div>
              <div className="font-mono text-label-sm text-on-surface mt-0.5">{panchangam.kuligai}</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const BUTTON_VARIANTS = {
  primary: 'bg-primary text-on-primary border-primary hover:bg-primary/90 shadow-sm',
  secondary: 'bg-secondary text-on-secondary border-secondary hover:bg-secondary/90 shadow-sm',
  outline: 'bg-surface-container-lowest text-on-surface border-outline hover:bg-surface-container-low',
  ghost: 'bg-transparent text-on-surface-variant border-transparent hover:bg-surface-container-low hover:text-on-surface',
  danger: 'bg-error text-on-error border-error hover:bg-error/90 shadow-sm',
};

const BUTTON_SIZES = {
  sm: 'px-3 py-1.5 text-label-md min-h-[34px]',
  md: 'px-4 py-2 text-label-md min-h-[40px]',
  lg: 'px-5 py-2.5 text-label-lg min-h-[44px]',
  touch: 'px-4 py-3 text-label-lg min-h-[48px]',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  icon,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-DEFAULT border font-label font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${TOKENS.shadows.focus} ${
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary
      } ${BUTTON_SIZES[size] || BUTTON_SIZES.md} ${className}`}
      {...props}
    >
      {icon && <span className="material-symbols-outlined text-[18px] shrink-0">{icon}</span>}
      <span className="leading-snug">{children}</span>
    </button>
  );
}

export function StatusBadge({ status, label, className = '' }) {
  const { t } = useI18n();
  const key = String(status || 'draft').toLowerCase();
  const meta = STATUS_STYLES[key] || STATUS_STYLES.draft;
  const displayLabel = label || (meta.i18nKey ? t(meta.i18nKey, status) : status);

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border font-label text-label-sm font-semibold whitespace-nowrap ${meta.badge} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot} ${meta.pulse ? 'animate-pulse' : ''}`}
      />
      <span>{displayLabel}</span>
    </span>
  );
}

export function KpiCard({
  label,
  value,
  delta,
  deltaLabel,
  deltaDirection = 'neutral',
  icon,
  to,
  onClick,
  accent = 'default',
  subtext,
  info,
}) {
  const accentStyles = {
    default: 'bg-surface-container-lowest border-outline-variant',
    primary: 'bg-primary-container/60 border-primary/30',
    success: 'bg-surface-container-lowest border-status-confirmed/30',
    warning: 'bg-status-pending-bg/50 border-status-pending/30',
  };

  const deltaColor =
    deltaDirection === 'up'
      ? 'text-status-confirmed bg-status-confirmed-bg'
      : deltaDirection === 'down'
      ? 'text-status-cancelled bg-status-cancelled-bg'
      : 'text-on-surface-variant bg-surface-container';

  const content = (
    <div
      className={`h-full rounded-md border p-4 shadow-card transition-all flex flex-col justify-between gap-2 ${
        accentStyles[accent] || accentStyles.default
      } ${to || onClick ? 'hover:shadow-card-hover hover:border-primary/40 cursor-pointer' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-label-md font-label text-on-surface-variant leading-snug break-words flex items-center gap-1">
          <span>{label}</span>
          {info && (
            <span
              title={info}
              aria-label={info}
              className="material-symbols-outlined text-[15px] text-on-surface-variant/70 hover:text-primary cursor-help"
            >
              info
            </span>
          )}
        </span>
        {icon && (
          <span className="w-8 h-8 rounded-DEFAULT bg-surface-container-low text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[18px]">{icon}</span>
          </span>
        )}
      </div>
      <div className="font-display text-headline-lg text-on-surface tabular-nums leading-tight break-words">
        {value}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
        {delta !== undefined && delta !== null ? (
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-label-sm font-label ${deltaColor}`}>
            <span>{delta}</span>
            {deltaLabel && <span className="opacity-85 font-normal">{deltaLabel}</span>}
          </span>
        ) : (
          <span className="text-label-sm text-on-surface-variant">{subtext || ''}</span>
        )}
        {(to || onClick) && (
          <span className="material-symbols-outlined text-[16px] text-primary shrink-0">arrow_forward</span>
        )}
      </div>
    </div>
  );

  if (to) {
    return (
      <Link to={to} className={`block rounded-md ${TOKENS.shadows.focus}`}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`block text-left w-full rounded-md ${TOKENS.shadows.focus}`}>
        {content}
      </button>
    );
  }
  return content;
}

export function PageContainer({ children, variant = 'fluid', className = '' }) {
  const widthClass =
    variant === 'public'
      ? 'w-full px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20'
      : 'w-full';
  return <div className={`${widthClass} flex flex-col gap-5 sm:gap-6 ${className}`}>{children}</div>;
}

export function DataTable({
  columns = [],
  rows = [],
  loading = false,
  error = null,
  emptyMessage = 'No records found',
  pageSize = 8,
  keyField = 'id',
  renderRowActions,
  onRetry,
}) {
  const { density } = useDensity();
  const [page, setPage] = useState(1);

  const cellPad = density === 'compact' ? 'px-3 py-2 text-label-md' : 'px-4 py-3 text-body-md';
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, safePage, pageSize]);

  if (loading) {
    return (
      <div className="p-8 text-center text-body-md text-on-surface-variant flex flex-col items-center gap-2">
        <span className="material-symbols-outlined text-[24px] animate-spin text-primary">progress_activity</span>
        <span>Loading...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center bg-status-cancelled-bg/50 border border-status-cancelled/30 rounded-DEFAULT m-4 flex flex-col items-center gap-2">
        <span className="material-symbols-outlined text-[24px] text-status-cancelled">error</span>
        <div className="text-body-md text-status-cancelled font-medium">{error}</div>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} icon="refresh">
            Retry
          </Button>
        )}
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className="p-4">
        <EmptyState
          title={emptyMessage}
          titleTa="பதிவுகள் இல்லை"
          description="Use the primary action button above or adjust your filters."
        />
      </div>
    );
  }

  return (
    <div>
<<<<<<< HEAD
      <div className="overflow-x-auto max-h-[55vh] lg:max-h-[64vh]">
=======
      {/* Mobile Card View (<768px) — prevents horizontal clipping */}
      <div className="md:hidden divide-y divide-outline-variant">
        {pagedRows.map((row, idx) => (
          <div key={row[keyField] ?? idx} className="p-3.5 bg-surface-container-lowest flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="font-medium text-on-surface">
                {columns[0]?.render ? columns[0].render(row) : row[columns[0]?.key]}
              </div>
              {renderRowActions && <div className="shrink-0">{renderRowActions(row)}</div>}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-label-sm">
              {columns.slice(1).map((col) => (
                <div key={col.key} className="min-w-0">
                  <span className="text-on-surface-variant block">{col.label}</span>
                  <span className="text-on-surface font-medium break-words">
                    {col.render ? col.render(row) : row[col.key]}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Desktop / Tablet Table View (>=768px) with sticky first + sticky actions column */}
      <div className="hidden md:block overflow-x-auto max-h-[460px]">
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10 bg-surface-container text-label-md font-label text-on-surface-variant border-b border-outline-variant">
            <tr>
              {columns.map((col, cIdx) => (
                <th
                  key={col.key}
                  className={`${cellPad} font-semibold whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''} ${
                    cIdx === 0 ? 'sticky left-0 z-20 bg-surface-container' : ''
                  }`}
                >
                  {col.label}
                </th>
              ))}
              {renderRowActions && (
                <th className={`${cellPad} text-right font-semibold sticky right-0 z-20 bg-surface-container border-l border-outline-variant/60`}>
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {pagedRows.map((row, idx) => (
              <tr
                key={row[keyField] ?? idx}
                className="group odd:bg-surface-container-lowest even:bg-surface-container-low/45 hover:bg-primary-container/25 transition-colors"
              >
                {columns.map((col, cIdx) => (
                  <td
                    key={col.key}
                    className={`${cellPad} text-on-surface ${col.align === 'right' ? 'text-right' : ''} ${
                      cIdx === 0
                        ? 'sticky left-0 z-[5] bg-surface-container-lowest group-even:bg-surface-container-low group-hover:bg-primary-container/25'
                        : ''
                    } ${col.className || ''}`}
                  >
                    {col.render ? col.render(row) : row[col.key]}
                  </td>
                ))}
                {renderRowActions && (
                  <td className={`${cellPad} text-right whitespace-nowrap sticky right-0 z-[6] bg-surface-container-lowest border-l border-outline-variant/60`}>
                    {renderRowActions(row)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length > pageSize && (
        <div className="px-4 py-2.5 border-t border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-2 text-label-md text-on-surface-variant">
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, rows.length)} of {rows.length}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Prev
            </Button>
            <span className="px-2 font-mono text-label-sm">
              {safePage}/{totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function FormField({ label, required, hint, error, children, className = '' }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {label && (
        <label className="text-label-md font-label text-on-surface leading-snug">
          {label}
          {required && <span className="text-error ml-0.5">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <span className="text-label-sm text-error flex items-center gap-1">
          <span className="material-symbols-outlined text-[14px]">error</span>
          <span>{error}</span>
        </span>
      ) : hint ? (
        <span className="text-label-sm text-on-surface-variant">{hint}</span>
      ) : null}
    </div>
  );
}

export function StickySaveBar({ dirty, saving, onSave, onReset, message = 'You have unsaved changes' }) {
  if (!dirty) return null;
  return (
    <div className="sticky bottom-3 z-30 rounded-md border border-primary/40 bg-surface-container-lowest shadow-popover px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-body-md text-on-surface font-medium">
        <span className="w-2.5 h-2.5 rounded-full bg-status-pending animate-pulse" />
        <span>{message}</span>
      </div>
      <div className="flex items-center gap-2">
        {onReset && (
          <Button variant="outline" size="sm" onClick={onReset} disabled={saving}>
            Discard
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={onSave} disabled={saving} icon="save">
          {saving ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, maxWidth = 'max-w-lg' }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className={`bg-surface-container-lowest border border-outline-variant rounded-md shadow-popover w-full ${maxWidth} overflow-hidden flex flex-col max-h-[90vh]`}>
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
          <h3 className="font-title text-title-lg text-on-surface">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-DEFAULT hover:bg-surface-container-low text-on-surface-variant"
            aria-label="Close modal"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-outline-variant bg-surface-container-low flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, footer }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex justify-end" role="dialog" aria-modal="true">
      <div className="bg-surface-container-lowest border-l border-outline-variant shadow-popover w-full max-w-md h-full flex flex-col">
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
          <h3 className="font-title text-title-lg text-on-surface">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-DEFAULT hover:bg-surface-container-low text-on-surface-variant"
            aria-label="Close drawer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-outline-variant bg-surface-container-low flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function IstDateInput({ label, value, onChange, required, error, min, max, className = '' }) {
  return (
    <FormField label={label} required={required} error={error} hint="IST (UTC+5:30)" className={className}>
      <input
        type="date"
        value={value}
        onChange={onChange}
        required={required}
        min={min}
        max={max}
        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md text-on-surface"
      />
    </FormField>
  );
}
