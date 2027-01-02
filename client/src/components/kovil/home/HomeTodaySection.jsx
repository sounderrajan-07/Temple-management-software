import React, { useState } from 'react';
import Icon from '../Icon';
import {
  formatDaysAway,
  formatDisplayDate,
  getFestivalDateParts,
  getTodayIsoLocal,
  pickBilingual,
} from '../../../lib/kovilFormat';

export default function HomeTodaySection({
  sessions,
  darshan,
  panchangam,
  upcomingFestival,
  announcements,
  lang,
  tk,
}) {
  const [showAllNotices, setShowAllNotices] = useState(false);
  const todayIso = panchangam?.date || getTodayIsoLocal();
  const formattedToday = formatDisplayDate(todayIso, lang);
  const visibleNotices = showAllNotices ? announcements : announcements.slice(0, 2);

  return (
    <section
      id="today"
      className="home-section home-section-divider home-anchor"
      aria-labelledby="home-today-heading"
    >
      <div className="home-section-head">
        <div>
          <p className="home-eyebrow tabular-nums">
            {formattedToday || tk('home.today.eyebrow_fallback')}
          </p>
          <h2
            id="home-today-heading"
            data-focus-target
            tabIndex={-1}
            className="home-section-title"
          >
            {tk('home.today.title')}
          </h2>
        </div>
      </div>

      {panchangam && (
        <div className="home-panchangam-strip" aria-label={tk('home.today.eyebrow_fallback')}>
          {panchangam.tithi && (
            <div className="home-panchangam-cell">
              <span className="home-panchangam-label">{tk('home.today.panchangam_tithi')}</span>
              <span className="home-panchangam-val">{pickBilingual(panchangam.tithi, lang)}</span>
            </div>
          )}
          {panchangam.nakshatra && (
            <div className="home-panchangam-cell">
              <span className="home-panchangam-label">{tk('home.today.panchangam_nakshatra')}</span>
              <span className="home-panchangam-val">{pickBilingual(panchangam.nakshatra, lang)}</span>
            </div>
          )}
          {panchangam.rahu_kalam && (
            <div className="home-panchangam-cell">
              <span className="home-panchangam-label">{tk('home.today.panchangam_rahu')}</span>
              <span className="home-panchangam-val">{panchangam.rahu_kalam}</span>
            </div>
          )}
          {(panchangam.sunrise || panchangam.sunset) && (
            <div className="home-panchangam-cell">
              <span className="home-panchangam-label">{tk('home.today.panchangam_sun')}</span>
              <span className="home-panchangam-val">
                {[panchangam.sunrise, panchangam.sunset].filter(Boolean).join(' / ')}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="home-today-grid">
        {/* Darshan timings hairline card */}
        <article className="marketing-card home-darshan-card">
          <div className="home-darshan-head">
            <h3 className="marketing-card-title">{tk('home.today.darshan_heading')}</h3>
            <span className="darshan-badge">
              <Icon name="clock" size={16} />
              <span>{darshan?.darshan_status || tk('home.today.status_unavailable')}</span>
            </span>
          </div>

          {sessions.length > 0 ? (
            <ul className="home-timings-list">
              {sessions.map((session, i) => (
                <li key={`${session.label}-${i}`} className="home-timing-row">
                  <span className="home-timing-label">{session.label}</span>
                  <span className="home-timing-range">{session.range}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: 0, color: 'var(--muted)' }}>{tk('home.today.timings_empty')}</p>
          )}

          {darshan && (
            <div className="home-darshan-meta">
              {darshan.queue_wait_mins !== undefined && darshan.queue_wait_mins !== null && (
                <div className="home-darshan-meta-item">
                  <span className="home-darshan-meta-key">{tk('home.today.queue_wait')}</span>
                  <span className="home-darshan-meta-val">
                    ~{darshan.queue_wait_mins} {tk('home.sevas.mins')}
                  </span>
                </div>
              )}
              {(darshan.next_aarti_name || darshan.next_aarti_time) && (
                <div className="home-darshan-meta-item">
                  <span className="home-darshan-meta-key">{tk('home.today.next_aarti')}</span>
                  <span className="home-darshan-meta-val">
                    {[darshan.next_aarti_name, darshan.next_aarti_time].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
              {darshan.prasad_status && (
                <div className="home-darshan-meta-item">
                  <span className="home-darshan-meta-key">{tk('home.today.prasadam')}</span>
                  <span className="home-darshan-meta-val">{darshan.prasad_status}</span>
                </div>
              )}
            </div>
          )}

          {darshan?.advisory_note && (
            <p className="home-advisory">
              <Icon name="info" size={17} />
              <span>{darshan.advisory_note}</span>
            </p>
          )}
        </article>

        {/* Next upcoming festival maroon panel */}
        <article
          id="festival"
          className="maroon-panel home-festival-panel home-anchor"
          aria-labelledby="home-festival-heading"
        >
          {upcomingFestival ? (
            <>
              <div className="home-festival-top">
                <div className="festival-date" aria-hidden="true">
                  <strong style={{ fontSize: '1.35rem' }}>
                    {getFestivalDateParts(upcomingFestival.dateStr, lang).day}
                  </strong>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>
                    {getFestivalDateParts(upcomingFestival.dateStr, lang).month}
                  </span>
                </div>
                <span className="home-festival-pill">
                  <Icon name="calendar" size={14} />
                  <span>{formatDaysAway(upcomingFestival.daysAway, lang)}</span>
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p className="home-eyebrow" style={{ color: '#ffb400', margin: 0 }}>
                  {tk('home.today.festival_eyebrow')}
                </p>
                <h3
                  id="home-festival-heading"
                  data-focus-target
                  tabIndex={-1}
                  className="home-festival-title"
                >
                  {upcomingFestival.festival.title}
                </h3>
                {upcomingFestival.festival.description && (
                  <p className="home-festival-desc">{upcomingFestival.festival.description}</p>
                )}
              </div>

              <p className="home-festival-date-line">
                {formatDisplayDate(upcomingFestival.dateStr, lang)}
              </p>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="home-eyebrow" style={{ color: '#ffb400', margin: 0 }}>
                {tk('home.today.festival_eyebrow')}
              </p>
              <h3
                id="home-festival-heading"
                data-focus-target
                tabIndex={-1}
                className="home-festival-title"
              >
                {tk('home.today.festival_empty_title')}
              </h3>
              <p className="home-festival-desc">{tk('home.today.festival_empty_body')}</p>
            </div>
          )}
        </article>
      </div>

      {/* Hairline announcements notice bar */}
      {announcements.length > 0 && (
        <div className="home-announcements" aria-label={tk('home.today.announcements_title')}>
          <div className="home-announcements-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Icon name="bell" size={18} />
              <span>{tk('home.today.announcements_title')}</span>
            </span>
            {announcements.length > 2 && (
              <button
                type="button"
                className="text-link"
                onClick={() => setShowAllNotices((v) => !v)}
              >
                {showAllNotices ? tk('home.today.announcements_show_less') : tk('home.today.announcements_show_all')}
              </button>
            )}
          </div>
          <ul className="home-announcements-list">
            {visibleNotices.map((notice) => (
              <li key={notice.id} className="home-announcement-item">
                <div className="home-announcement-title">{notice.title}</div>
                {notice.body && <p className="home-announcement-body">{notice.body}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
