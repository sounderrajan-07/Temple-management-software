import React from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import Motif from '../Motif';
import { AvailabilityBadge, StatePanel } from '../Bits';
import { formatInr, pickSevaMotif } from '../../../lib/kovilFormat';

export default function HomeSevasSection({ services, tk, bookTo = '/sevas', templeQuery = '' }) {
  const displayServices = services.slice(0, 6);

  return (
    <section
      id="sevas"
      className="home-section home-section-divider home-anchor"
      aria-labelledby="home-sevas-heading"
    >
      <div className="home-section-head">
        <div>
          <p className="home-eyebrow">{tk('home.sevas.eyebrow')}</p>
          <h2
            id="home-sevas-heading"
            data-focus-target
            tabIndex={-1}
            className="home-section-title"
          >
            {tk('home.sevas.title')}
          </h2>
          <p className="home-section-lead">{tk('home.sevas.subtitle')}</p>
        </div>
        {displayServices.length > 0 && (
          <Link to={bookTo} className="text-link">
            <span>{tk('home.sevas.see_all')}</span>
            <Icon name="chevron-right" size={18} />
          </Link>
        )}
      </div>

      {displayServices.length === 0 ? (
        <StatePanel
          variant="empty"
          icon="sparkles"
          title={tk('home.sevas.empty_title')}
          body={tk('home.sevas.empty_body')}
        />
      ) : (
        <div className="home-sevas-grid">
          {displayServices.map((service) => {
            const motifName = pickSevaMotif(service);
            const priceText = formatInr(service.price);
            return (
              <article key={service.id} className="marketing-card home-seva-card">
                <div className="home-seva-top">
                  <span className="arch-niche arch-niche-sm" aria-hidden="true">
                    <Motif name={motifName} size={22} />
                  </span>
                  <AvailabilityBadge state="available" />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                  {service.category && (
                    <p className="home-seva-cat">{service.category}</p>
                  )}
                  <h3 className="marketing-card-title">{service.name}</h3>
                  {service.description && (
                    <p className="home-seva-desc">{service.description}</p>
                  )}
                </div>

                <div className="home-seva-footer">
                  <div>
                    {priceText && <div className="home-seva-price">{priceText}</div>}
                    {service.duration_mins ? (
                      <div className="home-seva-duration">
                        <Icon name="clock" size={14} />
                        <span>
                          {service.duration_mins} {tk('home.sevas.mins')}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <Link to={`/book/${service.id}${templeQuery}`} className="btn btn-primary btn-sm btn-pill">
                    <span>{tk('home.sevas.book_cta')}</span>
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
