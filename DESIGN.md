# DESIGN.md — Temple Management Platform Design System

> **Status:** Complete V1 Design System
> **Visual Structure:** Adapted from the **Hoteller** luxury editorial layout (alternating rich dark/light bands, generous spacing, pill CTAs, crisp cards, and clean accordions).
> **Color Palettes:** **Sacred Ivory** (Default Portal Theme) & **Karthigai Deepam Glow** (Festive & Public Website Theme), extended with the shared **Temple Palette** named tokens.

## 1. Color System (Switchable via `data-theme`)

Both themes are controlled strictly via CSS custom properties so any temple can switch themes without touching component code. All existing Sacred Ivory and Karthigai Deepam Glow colors remain intact; the 8 named Temple Palette tokens and the shared Neutral & Surface Layer are mapped into both themes.

### 1.1 Theme A: Sacred Ivory (Calm / Default Portal Theme)
Best suited for daily admin, finance, counter, priest, and operational screens.

| Token Role | CSS Variable | Name | Hex | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Primary Dark Band / Nav | `--color-primary` | **Burgundy** | `#6B1D2A` | Hero bands, sidebar, dark showcase sections, primary headings |
| Primary Deep | `--color-primary-hover` | Deep Burgundy | `#531620` | Hover / active states on primary surfaces |
| Accent | `--color-accent` | **Golden Yellow** | `#D4A017` | Icons, active borders, checkmarks, highlight words on dark bands |
| Accent Text (AA Safe) | `--color-accent-text` | Antique Gold | `#8C6508` | Gold-tinted text/links on Ivory (`~4.9:1` contrast) |
| Primary CTA Fill | `--color-accent-cta` | Deep Burgundy | `#6B1D2A` | Solid pill buttons with white text (or Gold on dark bands) |
| Canvas (Light Band) | `--color-bg` | **Ivory** | `#FAF6EE` | Main page background, alternating light sections |
| Card Surface | `--color-surface` | Pure White | `#ffffff` | Cards, modals, tables, form inputs, pricing cards |
| Primary Text | `--color-text` | Espresso Ink | `#2A1F21` | Legacy primary headings and body copy on light bands (kept for existing components) |
| Muted Text | `--color-text-muted` | Warm Slate | `#6E5D60` | Legacy labels, captions, helper text (kept for existing components) |
| Text on Dark | `--color-text-on-dark` | Pure White | `#FFFFFF` | Headings and primary copy on Burgundy bands |
| Text on Dark Muted | `--color-text-on-dark-muted` | Warm Blush | `#E8D8DB` | Supporting copy on Burgundy bands |
| Border | `--color-border` | Sand Border | `#E6DDD0` | Crisp `1px` card borders, table dividers |
| Alternate Rich Maroon | `--color-temple-maroon` | **Temple Maroon** | `#7a1f2b` | Alternate rich maroon accent / hover / header band |
| Warm Gold Accent | `--color-sacred-gold` | **Sacred Gold** | `#c9a227` | Warm gold borders, icons, checkmarks, highlights (use `#1f1a17` text on light surfaces) |
| Sandstone Surface | `--color-surface-sandstone` | **Sandstone** | `#f7ede0` | Alternating light bands, table headers, subtle filter strips |
| Warm Canvas Option | `--color-bg-ivory` | **Warm Ivory** | `#fff9f0` | Warm page canvas option |
| Shared Primary Text | `--color-text-primary` | **Charcoal** | `#1f1a17` | Primary headings & body text |
| Shared Secondary Text | `--color-text-secondary` | **Muted Charcoal** | `#4a433e` | Captions, metadata, table sub-labels |

### 1.2 Theme B: Karthigai Deepam Glow (Warm / Festive & Public Website Theme)
Best suited for the public temple website, festival campaigns, and donation pages.

| Token Role | CSS Variable | Name | Hex | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Primary Dark Band / Nav | `--color-primary` | **Deep Wine** | `#4A1228` | Hero bands, header nav, dark showcase sections |
| Primary Deep | `--color-primary-hover` | Darker Wine | `#360D1D` | Hover / active states on primary surfaces |
| Accent | `--color-accent` | **Flame Orange** | `#E05A1E` | Festive highlights, icons, decorative borders, `NEW` badges |
| Accent Text (AA Safe) | `--color-accent-text` | Burnt Saffron | `#B8430D` | Contrast-safe saffron text / small labels; white-text button variant (`5.46:1`) |
| Accent CTA (AA Safe) | `--color-accent-cta` | Burnt Saffron | `#C2410C` | Solid pill CTA buttons with white text (`~5.2:1` contrast) |
| Canvas (Light Band) | `--color-bg` | **Warm Cream** | `#FFF4E2` | Main page background, alternating light sections |
| Card Surface | `--color-surface` | Pure White | `#ffffff` | Cards, modals, form inputs |
| Primary Text | `--color-text` | Deep Plum Ink | `#241018` | Legacy primary headings and body copy on light bands (kept for existing components) |
| Muted Text | `--color-text-muted` | Muted Plum | `#6B4E58` | Legacy labels, captions, helper text (kept for existing components) |
| Text on Dark | `--color-text-on-dark` | Pure White | `#FFFFFF` | Headings and primary copy on Deep Wine bands |
| Text on Dark Muted | `--color-text-on-dark-muted` | Soft Rose | `#E5D2D8` | Supporting copy on Deep Wine bands |
| Border | `--color-border` | Warm Biscuit | `#EBD9C3` | Crisp `1px` card borders, dividers |
| Festive CTA / Highlight | `--color-saffron` | **Saffron** | `#e8751a` | Festive CTA / highlight token — MUST use `#1f1a17` text on saffron buttons (`5.74:1`) |
| Alternate Rich Maroon | `--color-temple-maroon` | **Temple Maroon** | `#7a1f2b` | Alternate rich maroon accent / hover / header band |
| Warm Gold Accent | `--color-sacred-gold` | **Sacred Gold** | `#c9a227` | Gold borders, icons, checkmarks, highlights on dark surfaces; restrict on light surfaces |
| Sandstone Surface | `--color-surface-sandstone` | **Sandstone** | `#f7ede0` | Alternating light bands, table headers, subtle filter strips |
| Warm Canvas Option | `--color-bg-ivory` | **Warm Ivory** | `#fff9f0` | Warm page canvas option |
| Shared Primary Text | `--color-text-primary` | **Charcoal** | `#1f1a17` | Primary headings & body text |
| Shared Secondary Text | `--color-text-secondary` | **Muted Charcoal** | `#4a433e` | Captions, metadata, table sub-labels |
| Legacy Soft Surface | `--color-surface-warm` | Soft Cream White | `#FFFDF8` | Retained as an optional warm card surface for existing Karthigai components |

### 1.3 Temple Palette — 8 Named Tokens

| Token Name | CSS Variable | Name | Hex | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `temple-maroon` | `--color-temple-maroon` | Temple Maroon | `#7a1f2b` | Alternate rich maroon accent / hover / header band; AAA on Warm Ivory, White, Sandstone |
| `saffron` | `--color-saffron` | Saffron | `#e8751a` | Festive CTA / highlight token (use Charcoal `#1f1a17` text on buttons) |
| `sacred-gold` | `--color-sacred-gold` | Sacred Gold | `#c9a227` | Warm gold borders, icons, checkmarks, highlights; full text only on dark surfaces or with Charcoal text |
| `sandstone` | `--color-sandstone` | Sandstone | `#f7ede0` | Alternating light bands, table headers, subtle filter strips, soft tinted panels |
| `warm-ivory` | `--color-warm-ivory` | Warm Ivory | `#fff9f0` | Warm page canvas / ivory section background |
| `white` | `--color-white` | White | `#ffffff` | Cards, modals, inputs, high-clarity surfaces |
| `charcoal` | `--color-charcoal` | Charcoal | `#1f1a17` | Primary headings, body text, and text on Saffron/Sacred Gold |
| `muted-charcoal` | `--color-muted-charcoal` | Muted Charcoal | `#4a433e` | Captions, metadata, table sub-labels, secondary copy |

### 1.4 Shared Neutral & Surface Layer (Both Themes)

| Token Role | CSS Variable | Name | Hex | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Card Surface | `--color-surface` | White | `#ffffff` | Cards, modals, inputs (both themes) |
| Sandstone Surface | `--color-surface-sandstone` | Sandstone | `#f7ede0` | Alternating light bands, table headers, subtle filter strips |
| Warm Page Canvas Option | `--color-bg-ivory` | Warm Ivory | `#fff9f0` | Warm page canvas option |
| Shared Primary Text | `--color-text-primary` | Charcoal | `#1f1a17` | Primary headings & body text |
| Shared Secondary Text | `--color-text-secondary` | Muted Charcoal | `#4a433e` | Captions, metadata, table sub-labels |

### 1.5 Semantic Status Colors (Shared Across Both Themes)
Keep financial, counter, and security statuses **separate** from brand accents so users never confuse highlights with alerts.

| Status | Text / Icon Hex | Soft BG Hex | Usage |
| :--- | :--- | :--- | :--- |
| **Success / Paid / Closed** | `#15803D` | `#DCFCE7` | Verified payments, self-closed shifts, approved entries |
| **Warning / Pending** | `#B45309` | `#FEF3C7` | Pending payments, cash variance awaiting approval |
| **Danger / Void / Blocked** | `#B91C1C` | `#FEE2E2` | Failed webhooks, voids, rejected refunds, `403` errors |
| **Info / Support Mode** | `#1D4ED8` | `#DBEAFE` | Active support-grant impersonation banner (finance locked) |

### 1.6 WCAG Contrast Rules

- **Temple Maroon (`#7a1f2b`)** ↔ **Warm Ivory (`#fff9f0`)** = `9.75:1`, ↔ **White (`#ffffff`)** = `10.20:1`, ↔ **Sandstone (`#f7ede0`)** = `8.82:1` (AAA pass for text/buttons).
- **Charcoal (`#1f1a17`)** on **Warm Ivory (`#fff9f0`)** = `16.46:1`; **Muted Charcoal (`#4a433e`)** on **Warm Ivory** = `9.27:1` (AAA pass).
- **Saffron (`#e8751a`)** buttons MUST use **Charcoal (`#1f1a17`)** text (`5.74:1`, AA pass) — do **NOT** put `#ffffff` text on `#e8751a` (`3.00:1`, fails AA for normal text). Keep `#B8430D` Burnt Saffron if white button text is needed (`5.46:1`).
- **Saffron (`#e8751a`)** on **Deep Wine (`#4A1228`)** = `4.96:1` (AA pass for icons/accents/large labels); avoid small text of `#e8751a` on `#7a1f2b` (`3.40:1`).
- **Sacred Gold (`#c9a227`)** on **Charcoal (`#1f1a17`)** = `7.12:1` and on **Deep Wine (`#4A1228`)** = `6.16:1` (AA/AAA pass); on **Warm Ivory** (`2.31:1`) and **Sandstone** (`2.09:1`), restrict `#c9a227` strictly to borders, icons, checkmarks, dividers, or badges with `#1f1a17` text (`7.12:1`). Keep `#8C6508` Antique Gold for small gold-toned text on light backgrounds.
- **Sacred Gold (`#c9a227`)** on **Temple Maroon (`#7a1f2b`)** = `4.22:1` (large text, icons, and borders only — not small body text).

## 2. Typography (English + Tamil Ready)

Adapted from the Hoteller geometric + editorial serif pairing, with **Noto Sans Tamil** and **Noto Serif Tamil** fallbacks for bilingual temple UIs.

| Token | Font Family | Size | Weight | Line Height | Letter Spacing |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `display-xl` | `Plus Jakarta Sans, Noto Sans Tamil, Inter, sans-serif` | `56px` | `700` | `1.15` | `-0.02em` |
| `heading-lg` | `Plus Jakarta Sans, Noto Sans Tamil, Inter, sans-serif` | `40px` | `700` | `1.20` | `-0.015em` |
| `heading-md` | `Plus Jakarta Sans, Noto Sans Tamil, Inter, sans-serif` | `28px` | `700` | `1.25` | `0` |
| `subheading-accent` | `Playfair Display, Noto Serif Tamil, Georgia, serif` | `20px` | `400` | `1.40` | `0` |
| `body-lg` | `Inter, Noto Sans Tamil, system-ui, sans-serif` | `16px` | `400` | `1.60` | `0` |
| `body-sm` | `Inter, Noto Sans Tamil, system-ui, sans-serif` | `14px` | `400` | `1.55` | `0` |
| `label-md` | `Inter, Noto Sans Tamil, system-ui, sans-serif` | `14px` | `600` | `1.20` | `0` |
| `badge-sm` | `Inter, Noto Sans Tamil, system-ui, sans-serif` | `11px` | `700` | `1.00` | `0.04em` |

## 3. Spacing, Shapes & Elevation

- **Spacing Scale (`8px` base unit):** `xs: 8px` · `sm: 16px` · `md: 24px` · `lg: 48px` · `xl: 80px`
- **Border Radius:**
  - `none`: `0px` (full-bleed alternating bands)
  - `sm`: `6px` (form inputs, compact table badges, QR pass frames)
  - `md`: `10px` (standard dashboard cards, seva cards, KPI tiles)
  - `lg`: `14px` (pricing/plan cards, modal containers, booking preview panels)
  - `pill`: `9999px` (primary CTAs, `NEW` / `BEST VALUE` / `PENDING` badges, theme toggle)
- **Elevation:** Flat-to-soft. Rely on **surface contrast** (White cards floating on Ivory/Warm Cream or Burgundy/Deep Wine bands) and crisp `1px` borders (`--color-border`). Featured cards use an accent border (`--color-accent`) instead of heavy drop shadows.

## 4. Layout & Rhythm (Hoteller-Adapted)

### 4.1 Public Temple Website (`Karthigai Deepam Glow` default)
- Alternating full-bleed **Deep Wine** (`#4A1228`) and **Warm Cream** (`#FFF4E2`) vertical bands.
- Sticky header: transparent over the hero, transitioning smoothly to opaque Warm Cream / Ivory on scroll.
- Section patterns:
  - Centered section headers with serif `subheading-accent` beneath `heading-lg`.
  - **3-column grid** for Seva / Pooja catalog and Festival cards.
  - **50/50 split panels** for Temple Heritage / Darshan Timings / Online Donation highlights.
  - **2-column accordion** for FAQs, 80G Donation rules, and Seva instructions.
  - **Plan Comparison cards** (for SaaS landing): white `14px` rounded cards with horizontal dividers; featured **Medium / Trust** card highlighted with an accent border and top `BEST VALUE` pill.

### 4.2 Tenant Portal & Super Admin (`Sacred Ivory` default)
- Fixed **Burgundy** (`#6B1D2A`) left sidebar with Golden Yellow (`#D4A017`) active indicator.
- **Ivory** (`#FAF6EE`) main canvas with **Pure White** (`#ffffff`) cards (`10px` radius, `1px solid #E6DDD0`).
- **Impersonation Banner:** Full-width `#DBEAFE` / `#1D4ED8` top bar whenever `super_admin` or `support_executive` is inside a temple via an active `support_grant` (showing expiry timer + *Finance Locked* indicator).
- **Counter Shift Panel:** High-clarity KPI strip (Opening Float, Cash/UPI/Card, Expected vs Counted Variance) with instant semantic status pill (`Closed`, `Needs Approval`).
- **Tables & Lists:** Compact `14px` body, crisp horizontal dividers, right-aligned status pills and logged `Export CSV` actions.

## 5. Motion & Micro-interactions

- **Fast (`180ms ease-out`):** Button hover fills, active nav indicators, badge highlights, tooltip reveals.
- **Normal (`300ms ease-in-out`):** Accordion expand/collapse, sticky header scroll transition, modal open/close, theme preset switch.
- **Hero Keyword Accent (Public Site):** Subtle animated highlight word in `--color-accent` (e.g., cycling `"Online Seva"`, `"Annadhanam"`, `"Donations"`).

## 6. CSS Custom Properties & Tailwind Mapping

```css
/* ============================================================
   Shared Neutral & Surface Layer + 8 Named Temple Palette Tokens
   (both themes)
   ============================================================ */
:root {
  --color-surface: #ffffff;
  --color-surface-sandstone: #f7ede0;
  --color-bg-ivory: #fff9f0;
  --color-text-primary: #1f1a17;
  --color-text-secondary: #4a433e;

  /* 8 exact named temple palette tokens */
  --color-temple-maroon: #7a1f2b;
  --color-saffron: #e8751a;
  --color-sacred-gold: #c9a227;
  --color-sandstone: #f7ede0;
  --color-warm-ivory: #fff9f0;
  --color-white: #ffffff;
  --color-charcoal: #1f1a17;
  --color-muted-charcoal: #4a433e;
}

/* ============================================================
   Theme A — Sacred Ivory (default Admin / Counter / Super Admin)
   ============================================================ */
:root,
[data-theme="sacred-ivory"] {
  --color-primary: #6B1D2A;
  --color-primary-hover: #531620;
  --color-accent: #D4A017;
  --color-accent-text: #8C6508;
  --color-accent-cta: #6B1D2A;
  --color-bg: #FAF6EE;
  --color-surface: #ffffff;
  --color-surface-sandstone: #f7ede0;
  --color-bg-ivory: #fff9f0;
  --color-text: #2A1F21;
  --color-text-muted: #6E5D60;
  --color-text-primary: #1f1a17;
  --color-text-secondary: #4a433e;
  --color-text-on-dark: #FFFFFF;
  --color-text-on-dark-muted: #E8D8DB;
  --color-border: #E6DDD0;
  --color-temple-maroon: #7a1f2b;
  --color-sacred-gold: #c9a227;
}

/* ============================================================
   Theme B — Karthigai Deepam Glow (Public Website / Festival / Donation)
   ============================================================ */
[data-theme="karthigai-deepam"] {
  --color-primary: #4A1228;
  --color-primary-hover: #360D1D;
  --color-accent: #E05A1E;
  --color-accent-text: #B8430D;
  --color-accent-cta: #C2410C;
  --color-bg: #FFF4E2;
  --color-surface: #ffffff;
  --color-surface-warm: #FFFDF8; /* legacy soft cream surface option */
  --color-surface-sandstone: #f7ede0;
  --color-bg-ivory: #fff9f0;
  --color-text: #241018;
  --color-text-muted: #6B4E58;
  --color-text-primary: #1f1a17;
  --color-text-secondary: #4a433e;
  --color-text-on-dark: #FFFFFF;
  --color-text-on-dark-muted: #E5D2D8;
  --color-border: #EBD9C3;
  --color-saffron: #e8751a;
  --color-temple-maroon: #7a1f2b;
  --color-sacred-gold: #c9a227;
}
```

```js
// tailwind.config.js (extend)
colors: {
  // Existing theme-mapped tokens
  primary: 'var(--color-primary)',
  'primary-hover': 'var(--color-primary-hover)',
  accent: 'var(--color-accent)',
  'accent-text': 'var(--color-accent-text)',
  'accent-cta': 'var(--color-accent-cta)',
  canvas: 'var(--color-bg)',
  surface: 'var(--color-surface)',
  ink: 'var(--color-text)',
  muted: 'var(--color-text-muted)',
  'on-dark': 'var(--color-text-on-dark)',
  'on-dark-muted': 'var(--color-text-on-dark-muted)',
  border: 'var(--color-border)',

  // Shared Neutral & Surface Layer (both themes)
  'surface-sandstone': 'var(--color-surface-sandstone)',
  'bg-ivory': 'var(--color-bg-ivory)',
  'text-primary': 'var(--color-text-primary)',
  'text-secondary': 'var(--color-text-secondary)',

  // 8 exact named Temple Palette tokens
  'temple-maroon': 'var(--color-temple-maroon)',
  saffron: 'var(--color-saffron)',
  'sacred-gold': 'var(--color-sacred-gold)',
  sandstone: 'var(--color-sandstone)',
  'warm-ivory': 'var(--color-warm-ivory)',
  white: 'var(--color-white)',
  charcoal: 'var(--color-charcoal)',
  'muted-charcoal': 'var(--color-muted-charcoal)',
},
borderRadius: {
  sm: '6px',
  md: '10px',
  lg: '14px',
  pill: '9999px',
}
```
