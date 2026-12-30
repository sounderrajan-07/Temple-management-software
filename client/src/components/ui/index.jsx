import React, { useState, useMemo, useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { STATUS_STYLES, TOKENS } from '../../styles/tokens';
import { useDensity } from '../../context/DensityContext';
import { useI18n } from '../../context/I18nContext';

export function AnimatedNumber({ value, formatter }) {
  const num = Number(value) || 0;
  const [display, setDisplay] = useState(num);
  const prevRef = useRef(num);

  useEffect(() => {
    const start = prevRef.current;
    const diff = num - start;
    if (diff === 0) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      prevRef.current = num;
      setDisplay(num);
      return;
    }
    const duration = 380;
    const startTime = performance.now();
    let raf = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(start + diff * eased);
      prevRef.current = next;
      setDisplay(next);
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

export function PageHeader({
  title,
  subtitle,
  badges,
  actions,
  accentLabel,
  className = '',
}) {
  return (
    <div className={`flex flex-wrap items-start sm:items-center justify-between gap-4 ${className}`}>
      <div className="min-w-0 flex-1">
        {accentLabel && (
          <p className="font-serif text-subheading-accent text-accent-text mb-0.5">{accentLabel}</p>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-heading-md sm:text-headline-lg text-text-primary leading-tight break-words">
            {title}
          </h1>
          {badges}
        </div>
        {subtitle && (
          <p className="text-body-md text-text-secondary mt-1 max-w-3xl break-words">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
    </div>
  );
}

export function ChartCard({ title, subtitle, action, children, empty, emptyMessage = 'No data available for this period.', className = '' }) {
  return (
    <section className={`bg-surface border border-border rounded-md shadow-card p-5 flex flex-col gap-3.5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-title-lg text-text-primary leading-snug">{title}</h2>
          {subtitle && <p className="text-label-sm text-text-secondary mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {empty ? (
        <div className="flex-1 min-h-[120px] flex items-center justify-center rounded-sm bg-surface-sandstone/45 border border-dashed border-border px-4 py-6 text-center text-body-sm text-text-secondary">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between gap-2">{children}</div>
      )}
    </section>
  );
}

export function FilterBar({ children, className = '' }) {
  return (
    <div className={`p-3.5 sm:p-4 rounded-md bg-surface-sandstone/60 border border-border flex flex-wrap items-center gap-2.5 ${className}`}>
      {children}
    </div>
  );
}

export function SupportGrantBanner({
  operatorEmail,
  reason,
  countdown,
  expired = false,
  onExit,
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-status-review-bg text-status-review border-b border-status-review/30 px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-label-md"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
        <span className="inline-flex items-center gap-1.5 font-label font-semibold">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">support_agent</span>
          Support Grant Impersonation
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill bg-status-review text-on-dark font-label text-label-sm font-semibold">
          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">lock</span>
          Finance Locked
        </span>
        <span className="text-label-md">
          Operator: <strong>{operatorEmail}</strong>
          {reason ? ` · Reason: ${reason}` : ''}
        </span>
        {countdown && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-pill border tabular-nums text-label-sm font-semibold ${
              expired
                ? 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30'
                : 'bg-surface text-status-review border-status-review/30'
            }`}
            title="Support session expiry countdown"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">timer</span>
            {expired ? 'Expired' : countdown}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="hidden xl:inline text-label-sm text-status-review/85">
          Actions are audit-logged; finance mutations remain blocked.
        </span>
        <button
          type="button"
          onClick={onExit}
          className="px-3.5 py-1.5 rounded-pill bg-status-review text-on-dark font-label text-label-sm font-semibold hover:opacity-90 transition-opacity shrink-0"
        >
          Exit Support Session
        </button>
      </div>
    </div>
  );
}

export function PanchangamCard({ panchangam, compact = false }) {
  const { lang } = useI18n();
  if (!panchangam) return null;
  const pick = (obj) => (lang === 'ta' && obj?.ta ? obj.ta : obj?.en || '');
  const cells = [
    { label: lang === 'ta' ? 'திதி' : 'Tithi', value: pick(panchangam.tithi), tone: 'text-text-primary' },
    { label: lang === 'ta' ? 'நட்சத்திரம்' : 'Nakshatra', value: pick(panchangam.nakshatra), tone: 'text-text-primary' },
    { label: lang === 'ta' ? 'ராகு காலம்' : 'Rahu Kalam', value: panchangam.rahu_kalam, tone: 'text-status-cancelled', tabular: true },
    { label: lang === 'ta' ? 'சூரிய உதயம் / அஸ்தமனம்' : 'Sun Rise / Set', value: `${panchangam.sunrise} / ${panchangam.sunset}`, tone: 'text-text-primary', tabular: true },
  ];
  if (!compact) {
    cells.push(
      { label: lang === 'ta' ? 'எமகண்டம்' : 'Yamagandam', value: panchangam.yamagandam, tone: 'text-text-primary', tabular: true },
      { label: lang === 'ta' ? 'குளிகை' : 'Kuligai', value: panchangam.kuligai, tone: 'text-text-primary', tabular: true }
    );
  }
  return (
    <div className="rounded-md border border-border bg-surface-sandstone/55 p-4 sm:p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-md bg-sacred-gold/20 border border-sacred-gold/40 text-charcoal flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">wb_twilight</span>
          </span>
          <div>
            <h2 className="font-display text-title-md text-text-primary leading-snug">
              {lang === 'ta' ? 'இன்றைய பஞ்சாங்கம்' : "Today's Panchangam"}
            </h2>
            <div className="text-label-sm text-text-secondary tabular-nums">
              {panchangam.date} • {pick(panchangam.weekday)} • {panchangam.city}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(panchangam.auspicious || []).slice(0, 2).map((a, i) => (
            <span key={i} className="px-2.5 py-0.5 rounded-pill bg-surface border border-border text-text-primary text-label-sm font-label font-semibold">
              {pick(a)}
            </span>
          ))}
        </div>
      </div>

      <div className={`grid ${compact ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'} gap-2.5`}>
        {cells.map((cell) => (
          <div key={cell.label} className="p-3 rounded-sm bg-surface border border-border flex flex-col justify-between gap-1">
            <div className="text-label-sm text-text-secondary font-medium">{cell.label}</div>
            <div className={`font-semibold text-label-md leading-snug ${cell.tone} ${cell.tabular ? 'tabular-nums' : ''}`}>
              {cell.value}
            </div>
          </div>
        ))}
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
  sm: 'px-3 py-1.5 text-label-md min-h-[44px] sm:min-h-[34px]',
  md: 'px-4 py-2 text-label-md min-h-[44px] sm:min-h-[40px]',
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
  const [showInfo, setShowInfo] = useState(false);

  const accentStyles = {
    default: 'bg-surface border-border',
    primary: 'bg-primary-container/50 border-primary/25',
    success: 'bg-surface border-status-confirmed/30',
    warning: 'bg-status-pending-bg/45 border-status-pending/30',
  };

  // Enforce neutral muted styling for flat/zero deltas (₹0, +0, 0)
  const isZeroDelta =
    delta !== undefined &&
    delta !== null &&
    /^[+\-₹\s0.,%]+$/.test(String(delta).trim()) &&
    !/[1-9]/.test(String(delta));
  const resolvedDirection = isZeroDelta ? 'neutral' : deltaDirection;

  const deltaColor =
    resolvedDirection === 'up'
      ? 'text-status-confirmed bg-status-confirmed-bg'
      : resolvedDirection === 'down'
      ? 'text-status-cancelled bg-status-cancelled-bg'
      : 'text-text-secondary bg-surface-sandstone/80';

  const content = (
    <div
      className={`h-full min-h-[132px] rounded-md border p-4 shadow-card transition-[box-shadow,border-color] flex flex-col justify-between gap-2.5 ${
        accentStyles[accent] || accentStyles.default
      } ${to || onClick ? 'hover:shadow-card-hover hover:border-primary/40 cursor-pointer' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-1.5 min-w-0 flex-1">
          <span className="text-label-md font-label font-medium text-text-secondary leading-snug break-words">
            {label}
          </span>
          {info && (
            <span className="relative shrink-0 -mt-0.5">
              <button
                type="button"
                aria-label={`${label}: ${info}`}
                title={info}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowInfo((v) => !v);
                }}
                onBlur={() => setShowInfo(false)}
                className="inline-flex items-center justify-center w-6 h-6 rounded-full text-text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">info</span>
              </button>
              {showInfo && (
                <span
                  role="tooltip"
                  className="absolute left-0 top-6 z-30 w-56 p-2.5 rounded-sm bg-charcoal text-white text-label-sm font-normal shadow-popover leading-snug"
                >
                  {info}
                </span>
              )}
            </span>
          )}
        </div>
        {icon && (
          <span className="w-8 h-8 rounded-md bg-surface-sandstone/75 text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{icon}</span>
          </span>
        )}
      </div>

      <div className="font-display text-heading-md text-text-primary tabular-nums leading-tight break-words">
        {value}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 mt-auto min-h-[24px]">
        {delta !== undefined && delta !== null ? (
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-label-sm font-label tabular-nums min-w-0 max-w-full ${deltaColor}`}>
            <span className="truncate">{delta}</span>
            {deltaLabel && <span className="font-normal truncate">{deltaLabel}</span>}
          </span>
        ) : (
          <span className="text-label-sm text-text-secondary tabular-nums truncate">{subtext || ''}</span>
        )}
        {(to || onClick) && (
          <span className="material-symbols-outlined text-[16px] text-primary shrink-0" aria-hidden="true">arrow_forward</span>
        )}
      </div>
    </div>
  );

  if (to) {
    return (
      <Link to={to} className={`block h-full rounded-md ${TOKENS.shadows.focus}`}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`block h-full text-left w-full rounded-md ${TOKENS.shadows.focus}`}>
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
  emptyDescription = 'Records will appear here once available. Try adjusting your filters or check back later.',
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
        <span className="material-symbols-outlined text-[24px] animate-spin text-primary" aria-hidden="true">progress_activity</span>
        <span>Loading…</span>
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
          description={emptyDescription}
        />
      </div>
    );
  }

  return (
    <div>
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
      <div role="region" aria-label="Scrollable data table" tabIndex={0} className="hidden md:block overflow-x-auto max-h-[55vh] lg:max-h-[64vh] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10 bg-surface-sandstone text-label-md font-label text-text-primary border-b border-border">
            <tr>
              {columns.map((col, cIdx) => (
                <th
                  key={col.key}
                  className={`${cellPad} font-semibold whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''} ${
                    cIdx === 0 ? 'sticky left-0 z-20 bg-surface-sandstone' : ''
                  }`}
                >
                  {col.label}
                </th>
              ))}
              {renderRowActions && (
                <th className={`${cellPad} text-right font-semibold sticky right-0 z-20 bg-surface-sandstone border-l border-border`}>
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pagedRows.map((row, idx) => (
              <tr
                key={row[keyField] ?? idx}
                className="group odd:bg-surface even:bg-surface-sandstone/25 hover:bg-primary-container/25 transition-colors"
              >
                {columns.map((col, cIdx) => (
                  <td
                    key={col.key}
                    className={`${cellPad} text-text-primary ${col.align === 'right' ? 'text-right tabular-nums' : ''} ${
                      cIdx === 0
                        ? 'sticky left-0 z-[5] bg-surface group-even:bg-surface-sandstone/25 group-hover:bg-primary-container/25'
                        : ''
                    } ${col.className || ''}`}
                  >
                    {col.render ? col.render(row) : row[col.key]}
                  </td>
                ))}
                {renderRowActions && (
                  <td className={`${cellPad} text-right whitespace-nowrap sticky right-0 z-[6] bg-surface group-hover:bg-primary-container/25 border-l border-border`}>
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
            <span className="px-2 tabular-nums text-label-sm">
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

export function FormField({ label, htmlFor, required, hint, error, children, className = '' }) {
  const autoId = useId();
  let control = children;
  let labelFor = htmlFor;

  // Auto-wire label→control association when a single native form control is passed.
  if (!labelFor && React.isValidElement(children) && typeof children.type === 'string') {
    if (['input', 'select', 'textarea'].includes(children.type)) {
      labelFor = children.props.id || autoId;
      if (!children.props.id) {
        control = React.cloneElement(children, { id: labelFor });
      }
    }
  } else if (!labelFor && React.isValidElement(children) && children.props?.id && ['input', 'select', 'textarea'].includes(children.type)) {
    labelFor = children.props.id;
  }

  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {label && (
        <label htmlFor={labelFor} className="text-label-md font-label text-on-surface leading-snug">
          {label}
          {required && <span className="text-error ml-0.5">*</span>}
        </label>
      )}
      {control}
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
          {saving ? 'Saving…' : 'Save Changes'}
        </Button>
      </div>
    </div>
  );
}

function useDialogBehavior(open, onClose) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    const panel = panelRef.current;
    const focusableSelector =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const getFocusable = () =>
      Array.from(panel?.querySelectorAll(focusableSelector) || []).filter(
        (el) => el.getClientRects().length > 0
      );

    const focusTimer = window.setTimeout(() => {
      const els = getFocusable();
      (els[0] || panel)?.focus();
    }, 0);

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const els = getFocusable();
      if (!els.length) {
        e.preventDefault();
        panel?.focus();
        return;
      }
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  return panelRef;
}

export function Modal({ open, onClose, title, children, footer, maxWidth = 'max-w-lg' }) {
  const titleId = useId();
  const panelRef = useDialogBehavior(open, onClose);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`bg-surface-container-lowest border border-outline-variant rounded-lg shadow-popover w-full ${maxWidth} overflow-hidden flex flex-col max-h-[90vh] outline-none`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
          <h3 id={titleId} className="font-title text-title-lg text-on-surface">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-DEFAULT hover:bg-surface-container-low text-on-surface-variant"
            aria-label="Close modal"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
          </button>
        </div>
        <div className="p-5 overflow-y-auto overscroll-contain flex-1">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-outline-variant bg-surface-container-low flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, footer }) {
  const titleId = useId();
  const panelRef = useDialogBehavior(open, onClose);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="bg-surface-container-lowest border-l border-outline-variant shadow-popover w-full max-w-md h-full flex flex-col outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
          <h3 id={titleId} className="font-title text-title-lg text-on-surface">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-DEFAULT hover:bg-surface-container-low text-on-surface-variant"
            aria-label="Close drawer"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
          </button>
        </div>
        <div className="p-5 overflow-y-auto overscroll-contain flex-1">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-outline-variant bg-surface-container-low flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function IstDateInput({ label, value, onChange, required, error, min, max, className = '' }) {
  const inputId = useId();
  return (
    <FormField label={label} htmlFor={inputId} required={required} error={error} hint="IST (UTC+5:30)" className={className}>
      <input
        id={inputId}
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
