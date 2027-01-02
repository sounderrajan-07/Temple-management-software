import React from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import { ThemeToggle } from '../Bits';
import { formatLocation } from '../../../lib/kovilFormat';

export function HomeHowItWorks({ tk }) {
  const steps = [
    { num: '01', title: tk('home.steps.01_title'), body: tk('home.steps.01_body') },
    { num: '02', title: tk('home.steps.02_title'), body: tk('home.steps.02_body') },
    { num: '03', title: tk('home.steps.03_title'), body: tk('home.steps.03_body') },
  ];

  return (
    <section className="home-section home-section-divider" aria-labelledby="home-steps-heading">
      <div className="home-section-head">
        <div>
          <p className="home-eyebrow">{tk('home.steps.eyebrow')}</p>
          <h2 id="home-steps-heading" className="home-section-title">
            {tk('home.steps.title')}
          </h2>
        </div>
      </div>

      <ol className="home-steps-grid">
        {steps.map((step) => (
          <li key={step.num} className="home-step">
            <span className="home-step-num" aria-hidden="true">
              {step.num}
            </span>
            <h3 className="home-step-title">{step.title}</h3>
            <p className="home-step-body">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function HomeVisitSection({
  temple,
  sessions,
  darshan,
  priests,
  platformConfig,
  slug,
  tk,
  onOpenEnquiry,
}) {
  const locationText = formatLocation(temple);
  const timingsText = sessions.length > 0
    ? sessions.map((s) => s.range).join(' · ')
    : temple?.timings || tk('home.today.timings_empty');
  const legacyPath = slug ? `/website-legacy/${encodeURIComponent(slug)}` : '/website-legacy';

  return (
    <section className="home-section home-section-divider" aria-labelledby="home-visit-heading">
      <div className="home-visit-grid">
        <div className="home-visit-intro">
          <div>
            <p className="home-eyebrow">{tk('home.visit.eyebrow')}</p>
            <h2 id="home-visit-heading" className="home-section-title">
              {tk('home.visit.title')}
            </h2>
          </div>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.94rem', lineHeight: 1.55 }}>
            {tk('home.visit.intro')}
          </p>
          <button
            type="button"
            className="btn btn-secondary btn-pill"
            onClick={onOpenEnquiry}
          >
            <Icon name="bell" size={18} />
            <span>{tk('home.visit.ask_cta')}</span>
          </button>

          {platformConfig?.new_registrations_open && (
            <Link to={legacyPath} className="text-link">
              <span>{tk('home.visit.legacy_register')}</span>
              <Icon name="chevron-right" size={16} />
            </Link>
          )}
        </div>

        <dl className="home-visit-dl">
          <div className="home-step">
            <dt>
              <Icon name="map-pin" size={15} />
              <span>{tk('home.visit.address_label')}</span>
            </dt>
            <dd>{locationText || tk('home.visit.address_fallback')}</dd>
            {temple?.phone && (
              <dd>
                <a
                  href={`tel:${String(temple.phone).replace(/[^\d+]/g, '')}`}
                  className="text-link tabular-nums"
                >
                  {temple.phone}
                </a>
              </dd>
            )}
          </div>

          <div className="home-step">
            <dt>
              <Icon name="clock" size={15} />
              <span>{tk('home.visit.hours_label')}</span>
            </dt>
            <dd className="tabular-nums">{timingsText}</dd>
            {temple?.email && (
              <dd>
                <a href={`mailto:${temple.email}`} className="text-link">
                  {temple.email}
                </a>
              </dd>
            )}
          </div>

          <div className="home-step">
            <dt>
              <Icon name="info" size={15} />
              <span>{tk('home.visit.good_label')}</span>
            </dt>
            <dd>{darshan?.advisory_note || tk('home.visit.good_default')}</dd>
            {Array.isArray(priests) && priests.length > 0 && (
              <dd style={{ color: 'var(--muted)', fontSize: '0.86rem' }}>
                <strong>{tk('home.priests_label')}:</strong>{' '}
                {priests.slice(0, 3).map((p) => p.full_name).filter(Boolean).join(', ')}
              </dd>
            )}
          </div>
        </dl>
      </div>
    </section>
  );
}

export function HomeFaqSection({ tk }) {
  const items = [
    { q: tk('home.faq.q1'), a: tk('home.faq.a1') },
    { q: tk('home.faq.q2'), a: tk('home.faq.a2') },
    { q: tk('home.faq.q3'), a: tk('home.faq.a3') },
    { q: tk('home.faq.q4'), a: tk('home.faq.a4') },
    { q: tk('home.faq.q5'), a: tk('home.faq.a5') },
    { q: tk('home.faq.q6'), a: tk('home.faq.a6') },
  ];

  return (
    <section className="home-section home-section-divider" aria-labelledby="home-faq-heading">
      <div className="home-faq-grid">
        <div>
          <p className="home-eyebrow">{tk('home.faq.eyebrow')}</p>
          <h2 id="home-faq-heading" className="home-section-title">
            {tk('home.faq.title')}
          </h2>
        </div>

        {/* Native <details>/<summary> — zero JS toggle state. */}
        <div className="faq-list">
          {items.map((item, idx) => (
            <details key={idx}>
              <summary className="faq-summary">
                <span>{item.q}</span>
                <span className="faq-plus" aria-hidden="true">
                  <Icon name="plus" size={20} />
                </span>
              </summary>
              <div className="faq-answer">{item.a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HomeClosingCta({ temple, sessions, tk, bookTo = '/mobile?tab=book', onJumpTo }) {
  const locationText = formatLocation(temple);
  const timingsText = sessions.length > 0 ? sessions.map((s) => s.range).join(' · ') : '';
  const metaLine = [timingsText, locationText].filter(Boolean).join(' • ');

  return (
    <section className="home-section" aria-labelledby="home-closing-heading">
      <div className="closing-cta home-closing-row">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p className="home-eyebrow" style={{ margin: 0 }}>{tk('home.closing.eyebrow')}</p>
          <h2 id="home-closing-heading" className="home-section-title">
            {tk('home.closing.title')}
          </h2>
          {metaLine && (
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.94rem' }} className="tabular-nums">
              {metaLine}
            </p>
          )}
          <div className="home-mobile-theme-row" style={{ marginTop: 6 }}>
            <span style={{ fontSize: '0.86rem', color: 'var(--muted)', fontWeight: 600 }}>
              {tk('home.appearance_label')}
            </span>
            <ThemeToggle compact />
          </div>
        </div>

        <div className="home-closing-actions">
          <Link to={bookTo} className="btn btn-primary btn-lg btn-pill">
            <Icon name="flame" size={18} />
            <span>{tk('home.hero.cta_book')}</span>
          </Link>
          <button
            type="button"
            className="btn btn-secondary btn-lg btn-pill"
            onClick={() => onJumpTo('sevas')}
          >
            <span>{tk('home.closing.explore')}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
