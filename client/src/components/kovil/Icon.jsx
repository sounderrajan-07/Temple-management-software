import React from 'react';

const ICON_PATHS = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M9.5 20v-5.5h5V20" />
    </>
  ),
  flame: (
    <>
      <path d="M12 2.5c1.8 2.8 4.8 4.9 4.8 8.7a4.8 4.8 0 0 1-9.6 0c0-1.6.7-3 1.8-4.2.1 1.4.8 2.2 1.8 2.4-.5-2.3.1-4.8 1.2-6.9Z" />
      <path d="M7.5 19h9" />
      <path d="M9 21.5h6" />
    </>
  ),
  ticket: (
    <>
      <path d="M3.5 8a1.5 1.5 0 0 1 1.5-1.5h14A1.5 1.5 0 0 1 20.5 8v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-2a2 2 0 0 0 0-4Z" />
      <path d="M9.5 6.8v10.4" strokeDasharray="2 2.2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.2" r="3.7" />
      <path d="M4.8 20.2c1.2-3.7 4-5.7 7.2-5.7s6 2 7.2 5.7" />
    </>
  ),
  heart: (
    <path d="M12 20s-7-4.4-8.4-8.6C2.4 7.7 4.8 4.5 8.1 4.5c1.7 0 3.1.9 3.9 2.2.8-1.3 2.2-2.2 3.9-2.2 3.3 0 5.7 3.2 4.5 6.9C19 15.6 12 20 12 20Z" />
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.2V12l3.4 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3.2v3.6M16 3.2v3.6" />
    </>
  ),
  'map-pin': (
    <>
      <path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.1M12 19.1v2.1M4.9 4.9l1.5 1.5M17.6 17.6l1.5 1.5M2.8 12h2.1M19.1 12h2.1M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5" />
    </>
  ),
  moon: (
    <path d="M19.4 14.8A7.8 7.8 0 0 1 9.2 4.6a7.8 7.8 0 1 0 10.2 10.2Z" />
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.8 12h16.4" />
      <ellipse cx="12" cy="12" rx="3.8" ry="8.5" />
    </>
  ),
  'chevron-right': <path d="m9.5 6 6 6-6 6" />,
  'chevron-down': <path d="m6 9.5 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12.5 4.3 4.3L19 7.2" />,
  alert: (
    <>
      <path d="M12 4 3.4 19.2h17.2Z" />
      <path d="M12 9.5v4.5M12 16.8v.1" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 10.8v5M12 7.6v.1" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.6 15.6 4.4 4.4" />
    </>
  ),
  printer: (
    <>
      <path d="M7 8.5V4h10v4.5" />
      <path d="M7 16.5H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
      <rect x="7" y="13.5" width="10" height="6.5" rx="1" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 11.5A7.5 7.5 0 1 0 17.3 17" />
      <path d="M19.5 6v5.5H14" />
    </>
  ),
  'log-in': (
    <>
      <path d="M14 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4" />
      <path d="M4.5 12h10.5M11.2 8.2 15 12l-3.8 3.8" />
    </>
  ),
  'log-out': (
    <>
      <path d="M10 4.5H6A1.5 1.5 0 0 0 4.5 6v12A1.5 1.5 0 0 0 6 19.5h4" />
      <path d="M9.5 12h10.5M16.2 8.2 20 12l-3.8 3.8" />
    </>
  ),
  'arrow-left': <path d="M19 12H5.5M10.5 6.5 5 12l5.5 5.5" />,
  bell: (
    <>
      <path d="M6.2 16.5V11a5.8 5.8 0 0 1 11.6 0v5.5l1.7 2H4.5Z" />
      <path d="M10 18.8a2 2 0 0 0 4 0" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.2 4.8 6.2v5.4c0 4.6 3 7.8 7.2 9.2 4.2-1.4 7.2-4.6 7.2-9.2V6.2Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  sparkles: (
    <>
      <path d="m12 3.5 1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7Z" />
      <path d="M18.5 15.5v3M17 17h3M5.8 4.8v2.2M4.7 5.9h2.2" />
    </>
  ),
};

export default function Icon({ name, size = 20, strokeWidth = 1.75, className = '', title, ...rest }) {
  const path = ICON_PATHS[name];
  if (!path) return null;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      focusable="false"
      {...rest}
    >
      {title && <title>{title}</title>}
      {path}
    </svg>
  );
}
