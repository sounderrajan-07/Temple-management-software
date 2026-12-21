/**
 * TempleOS Design System Tokens (Single Source of Truth)
 *
 * Brand Identity:
 * - Primary: Deep Maroon (#7A1F2B) — sanctum authority, primary actions, completed status
 * - Secondary / Accent: Sacred Saffron (#E8751A) & Temple Gold (#C9A227)
 * - Surface: Warm Cream (#FFF9F0) with crisp white (#FFFFFF) elevated cards
 * - Ink: High-contrast Dark Espresso (#1F1A17) & Warm Slate (#4A433E)
 *
 * Use Tailwind semantic classes (bg-primary, text-on-surface, border-outline-variant, etc.)
 * rather than hardcoding hex values inside screens.
 */

export const TOKENS = {
  colors: {
    brand: {
      primary: '#7A1F2B',
      onPrimary: '#FFFFFF',
      primaryContainer: '#FCE8EB',
      onPrimaryContainer: '#520F18',
      secondary: '#E8751A',
      onSecondary: '#2B1100',
      tertiary: '#C9A227',
      onTertiary: '#241A00',
    },
    surface: {
      canvas: '#FFF9F0',
      card: '#FFFFFF',
      low: '#FDF5EA',
      container: '#F7EDE0',
      high: '#EFE3D3',
      outline: '#C5B8A8',
      outlineVariant: '#E6DACB',
    },
    ink: {
      primary: '#1F1A17',
      secondary: '#4A433E',
    },
    semantic: {
      success: '#15803D',
      successBg: '#DCFCE7',
      warning: '#B45309',
      warningBg: '#FEF3C7',
      danger: '#B91C1C',
      dangerBg: '#FEE2E2',
      live: '#DC2626',
      liveBg: '#FEE2E2',
      completed: '#7A1F2B',
      completedBg: '#FCE8EB',
      draft: '#4B5563',
      draftBg: '#EFE3D3',
    },
  },
  typography: {
    fontStacks: {
      display: '"Playfair Display", "Noto Serif Tamil", Georgia, serif',
      sans: '"Inter", "Noto Sans Tamil", system-ui, sans-serif',
      mono: '"JetBrains Mono", monospace',
    },
    scale: {
      'display-lg': '44px / 52px',
      'display-md': '36px / 44px',
      'headline-lg': '28px / 36px',
      'headline-md': '22px / 28px',
      'title-lg': '18px / 24px',
      'title-md': '16px / 22px',
      'body-lg': '16px / 24px',
      'body-md': '14px / 20px',
      'label-lg': '14px / 20px',
      'label-md': '12px / 16px',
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
    sm: '4px',
    default: '8px',
    md: '12px',
    lg: '16px',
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
 * Platform-wide canonical status colour language:
 * - Confirmed / Active = green
 * - Pending = amber
 * - Cancelled / Rejected = red
 * - Completed = maroon/neutral
 * - Live = red pulse
 * - Draft / Inactive = grey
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
};
