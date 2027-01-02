import React from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import GopuramArt from '../GopuramArt';
import { formatDaysAway, formatLocation, getTempleDisplayName } from '../../../lib/kovilFormat';

export default function HomeHero({
  temple,
  sessions,
  upcomingFestival,
  lang,
  tk,
  bookTo = '/mobile?tab=book',
  onJumpTo,
}) {
  const templeName = getTempleDisplayName(temple, lang);
  const locationText = formatLocation(temple);

  return (
    <section className="home-hero" aria-labelledby="home-hero-heading">
      <div className="home-hero-grid">
        <div className="home-hero-copy">
          {/* No eyebrow line and no pulsing dot above the Home H1. */}
          <h1 id="home-hero-heading" className="home-hero-title">
            {templeName ? (
              <>
                {templeName}{' '}
                <span className="home-title-accent">
                  {tk('home.hero.title_accent')}
                </span>
              </>
            ) : (
              <>
                {tk('home.hero.title_lead')}{' '}
                <span className="home-title-accent">
                  {tk('home.hero.title_accent')}
                </span>
              </>
            )}
          </h1>

          <p className="home-hero-lead">
            {temple?.deity
              ? `${temple.deity}. ${tk('home.hero.subtitle_default')}`
              : tk('home.hero.subtitle_default')}
          </p>

          <div className="home-hero-actions">
            <Link to={bookTo} className="btn btn-primary btn-lg btn-pill">
              <Icon name="flame" size={18} />
              <span>{tk('home.hero.cta_book')}</span>
            </Link>
            <button
              type="button"
              className="btn btn-secondary btn-lg btn-pill"
              onClick={() => onJumpTo('sevas')}
            >
              <span>{tk('home.hero.cta_explore')}</span>
              <Icon name="chevron-right" size={18} />
            </button>
          </div>

          <div className="quick-access" role="group" aria-label={tk('home.hero.quick_group_label')}>
            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onJumpTo('today')}
            >
              <span className="home-quick-tile-body">
                <span className="home-quick-tile-label">{tk('home.hero.quick_darshan_label')}</span>
                {sessions.length > 0 ? (
                  sessions.map((s, idx) => (
                    <span key={idx} className="home-quick-tile-meta tabular-nums">
                      {s.range}
                    </span>
                  ))
                ) : (
                  <span className="home-quick-tile-meta">{tk('home.hero.quick_darshan_fallback')}</span>
                )}
              </span>
              <Icon name="chevron-down" size={18} />
            </button>

            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onJumpTo('festival')}
            >
              <span className="home-quick-tile-body">
                <span className="home-quick-tile-label">{tk('home.hero.quick_festival_label')}</span>
                {upcomingFestival ? (
                  <>
                    <span className="home-quick-tile-meta">{upcomingFestival.festival.title}</span>
                    <span className="home-quick-tile-sub tabular-nums">
                      {formatDaysAway(upcomingFestival.daysAway, lang)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="home-quick-tile-meta">{tk('home.hero.quick_festival_none')}</span>
                    <span className="home-quick-tile-sub">{tk('home.hero.quick_festival_none_sub')}</span>
                  </>
                )}
              </span>
              <Icon name="chevron-down" size={18} />
            </button>
          </div>

          <ul className="home-assurance-list">
            <li className="home-assurance-item">
              <Icon name="clock" size={16} />
              <span>{tk('home.hero.assurance_1')}</span>
            </li>
            <li className="home-assurance-item">
              <Icon name="globe" size={16} />
              <span>{tk('home.hero.assurance_2')}</span>
            </li>
            <li className="home-assurance-item">
              <Icon name="shield" size={16} />
              <span>{tk('home.hero.assurance_3')}</span>
            </li>
          </ul>
        </div>

        <div className="maroon-panel hero-art-panel">
          {locationText && (
            <div className="hero-location-plaque">
              <Icon name="map-pin" size={15} />
              <span>{locationText}</span>
            </div>
          )}
          <GopuramArt className="hero-art-svg" />
          <p className="hero-art-caption">
            {temple?.trust_name || tk('home.hero.art_caption_default')}
          </p>
        </div>
      </div>
    </section>
  );
}
