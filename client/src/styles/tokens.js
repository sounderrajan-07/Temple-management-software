/**
 * TempleOS Design System Tokens (Single Source of Truth)
 *
 * Brand Identity — Sacred Modern Design System:
 * - Primary: Burgundy (#6B1D2A) — sanctum authority, sidebar, primary actions
 * - Accent: Temple Gold (#D4A017) — active indicators, icons, highlights
 * - Canvas: Ivory (#FAF6EE) with Pure White (#FFFFFF) cards (10px radius, 1px border)
 * - Ink: Espresso (#2A1F21) & Warm Slate (#6E5D60)
 * - Karthigai Deepam Glow values are applied via [data-theme="karthigai-deepam"] CSS vars.
 *
 * Use Tailwind semantic classes (bg-primary, text-on-surface, border-outline-variant, etc.)
 * rather than hardcoding hex values inside screens.
 */

export const TOKENS = {
  colors: {
    brand: {
      primary: '#6B1D2A',
      primaryHover: '#531620',
      onPrimary: '#FFFFFF',
      primaryContainer: '#FCE8EB',
      onPrimaryContainer: '#520F18',
      accent: '#D4A017',
      accentText: '#8C6508',
      accentCta: '#6B1D2A',
      templeMaroon: '#7a1f2b',
      sacredGold: '#c9a227',
      saffron: '#e8751a',
      secondary: '#D4A017',
      onSecondary: '#2A1F21',
      tertiary: '#D4A017',
      onTertiary: '#2A1F21',
    },
    surface: {
      canvas: '#FAF6EE',
      canvasWarm: '#fff9f0',
      card: '#ffffff',
      sandstone: '#f7ede0',
      low: '#F5EFE4',
      container: '#F0E8DA',
      high: '#E7DCCC',
      outline: '#D8CCBC',
      outlineVariant: '#E6DDD0',
    },
    ink: {
      primary: '#1f1a17',
      secondary: '#4a433e',
      legacyPrimary: '#2A1F21',
      legacySecondary: '#6E5D60',
    },
    semantic: {
      success: '#15803D',
      successBg: '#DCFCE7',
      warning: '#B45309',
      warningBg: '#FEF3C7',
      danger: '#B91C1C',
      dangerBg: '#FEE2E2',
      live: '#B91C1C',
      liveBg: '#FEE2E2',
      completed: '#15803D',
      completedBg: '#DCFCE7',
      info: '#1D4ED8',
      infoBg: '#DBEAFE',
      draft: '#4B5563',
      draftBg: '#F3F4F6',
    },
  },
  typography: {
    fontStacks: {
      display: '"Plus Jakarta Sans", "Noto Sans Tamil", "Inter", sans-serif',
      serif: '"Playfair Display", "Noto Serif Tamil", Georgia, serif',
      sans: '"Inter", "Noto Sans Tamil", system-ui, sans-serif',
      mono: '"JetBrains Mono", monospace',
    },
    scale: {
      'display-xl': '56px / 1.15',
      'heading-lg': '40px / 1.20',
      'heading-md': '28px / 1.25',
      'subheading-accent': '20px / 1.40',
      'body-sm': '14px / 1.55',
      'badge-sm': '11px / 1.00',
      'display-lg': '44px / 52px',
      'display-md': '36px / 44px',
      'headline-lg': '28px / 36px',
      'headline-md': '22px / 28px',
      'title-lg': '18px / 24px',
      'title-md': '16px / 22px',
      'body-lg': '16px / 1.60',
      'body-md': '14px / 20px',
      'label-lg': '14px / 20px',
      'label-md': '14px / 1.20',
      'label-sm': '11px / 14px',
    },
  },
  spacing: {
    pagePadding: 'p-4 lg:p-6',
    sectionGap: 'gap-6',
    cardPadding: 'p-4 sm:p-5',
    touchTargetMin: 'min-h-[44px]',
  },
  radius: {
    sm: '6px',
    default: '8px',
    md: '10px',
    lg: '14px',
    xl: '20px',
    pill: '9999px',
    full: '9999px',
  },
  shadows: {
    card: 'shadow-card',
    cardHover: 'shadow-card-hover',
    popover: 'shadow-popover',
    focus: 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2',
  },
  density: {
    comfortable: {
      rowPadding: 'px-4 py-3.5',
      textSize: 'text-body-md',
    },
    compact: {
      rowPadding: 'px-3 py-2',
      textSize: 'text-label-md',
    },
  },
};

/**
 * Platform-wide canonical status colour language (shared across both themes):
 * - Success / Paid / Closed / Confirmed / Active / Completed = green #15803D on #DCFCE7
 * - Warning / Pending / Needs Approval = amber #B45309 on #FEF3C7
 * - Danger / Void / Blocked / Cancelled / Rejected / Live = red #B91C1C on #FEE2E2
 * - Info / Support Mode = blue #1D4ED8 on #DBEAFE
 * - Draft / Inactive = neutral grey
 * Brand accent colours are never used for alerts or financial statuses.
 */
export const STATUS_STYLES = {
  confirmed: {
    badge: 'bg-status-confirmed-bg text-status-confirmed border-status-confirmed/30',
    dot: 'bg-status-confirmed',
    pulse: false,
    i18nKey: 'status.confirmed',
  },
  active: {
    badge: 'bg-status-confirmed-bg text-status-confirmed border-status-confirmed/30',
    dot: 'bg-status-confirmed',
    pulse: false,
    i18nKey: 'status.active',
  },
  pending: {
    badge: 'bg-status-pending-bg text-status-pending border-status-pending/30',
    dot: 'bg-status-pending',
    pulse: false,
    i18nKey: 'status.pending',
  },
  cancelled: {
    badge: 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30',
    dot: 'bg-status-cancelled',
    pulse: false,
    i18nKey: 'status.cancelled',
  },
  rejected: {
    badge: 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30',
    dot: 'bg-status-cancelled',
    pulse: false,
    i18nKey: 'status.rejected',
  },
  completed: {
    badge: 'bg-status-completed-bg text-status-completed border-status-completed/30',
    dot: 'bg-status-completed',
    pulse: false,
    i18nKey: 'status.completed',
  },
  live: {
    badge: 'bg-status-live-bg text-status-live border-status-live/30',
    dot: 'bg-status-live',
    pulse: true,
    i18nKey: 'status.live',
  },
  draft: {
    badge: 'bg-status-draft-bg text-status-draft border-outline',
    dot: 'bg-status-draft',
    pulse: false,
    i18nKey: 'status.draft',
  },
  inactive: {
    badge: 'bg-status-draft-bg text-status-draft border-outline',
    dot: 'bg-status-draft',
    pulse: false,
    i18nKey: 'status.inactive',
  },
  /* Sacred Modern semantic aliases */
  paid: {
    badge: 'bg-status-confirmed-bg text-status-confirmed border-status-confirmed/30',
    dot: 'bg-status-confirmed',
    pulse: false,
    i18nKey: 'status.paid',
  },
  closed: {
    badge: 'bg-status-confirmed-bg text-status-confirmed border-status-confirmed/30',
    dot: 'bg-status-confirmed',
    pulse: false,
    i18nKey: 'status.closed',
  },
  needs_approval: {
    badge: 'bg-status-pending-bg text-status-pending border-status-pending/30',
    dot: 'bg-status-pending',
    pulse: false,
    i18nKey: 'status.needs_approval',
  },
  blocked: {
    badge: 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30',
    dot: 'bg-status-cancelled',
    pulse: false,
    i18nKey: 'status.blocked',
  },
  void: {
    badge: 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30',
    dot: 'bg-status-cancelled',
    pulse: false,
    i18nKey: 'status.void',
  },
  review: {
    badge: 'bg-status-review-bg text-status-review border-status-review/30',
    dot: 'bg-status-review',
    pulse: false,
    i18nKey: 'status.review',
  },
};
