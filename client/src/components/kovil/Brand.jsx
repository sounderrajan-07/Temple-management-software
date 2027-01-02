import React from 'react';
import { Link } from 'react-router-dom';

function GopuramMark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2.2v2" />
      <path d="M8.5 6.5h7l1 3h-9l1-3Z" />
      <path d="M6.8 9.5h10.4l1.2 4H5.6l1.2-4Z" />
      <path d="M4.5 13.5h15l1.3 6.5H3.2l1.3-6.5Z" />
      <path d="M10 20v-3.5a2 2 0 0 1 4 0V20" />
      <path d="M2.5 20.5h19" />
    </svg>
  );
}

/**
 * Brand mark for Kovil Seva shell.
 * - sidebar: mark-only <1024px (with aria-label), mark + wordmark >=1024px.
 * - header: always shows compact mark + wordmark (hidden via CSS on >=1024px header).
 */
export default function Brand({
  to = '/website',
  name = 'TempleOS',
  subtitle = 'Kovil Seva',
  variant = 'sidebar',
}) {
  const showDesktopOnlyWordmark = variant === 'sidebar';

  return (
    <Link to={to} className="kovil-brand" aria-label={`${name} — ${subtitle}`}>
      <span className="kovil-brand-badge" aria-hidden="true">
        <GopuramMark />
      </span>
      <span className={`kovil-brand-text ${showDesktopOnlyWordmark ? 'kovil-brand-wordmark-desktop' : ''}`}>
        <span className="kovil-brand-name">{name}</span>
        {subtitle && <span className="kovil-brand-sub">{subtitle}</span>}
      </span>
    </Link>
  );
}
