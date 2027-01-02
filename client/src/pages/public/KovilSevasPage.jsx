import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { createKovilTranslator } from '../../data/kovilTranslations';
import { getKovilNavItems } from '../../lib/kovilNav';
import { formatInr, getTodayIsoLocal, pickSevaMotif } from '../../lib/kovilFormat';
import {
  DEFAULT_TEMPLE_SLUG,
  buildTempleQuery,
  runWithConcurrency,
} from '../../lib/kovilBooking';
import KovilLayout from '../../components/kovil/KovilLayout';
import Icon from '../../components/kovil/Icon';
import Motif from '../../components/kovil/Motif';
import {
  AvailabilityBadge,
  CardSkeleton,
  Skeleton,
  StatePanel,
  ThemeToggle,
} from '../../components/kovil/Bits';

export default function KovilSevasPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { lang } = useI18n();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const slugParam = searchParams.get('temple') || DEFAULT_TEMPLE_SLUG;
  const templeSlug = slugParam === DEFAULT_TEMPLE_SLUG ? null : slugParam;
  const initialCategory = searchParams.get('category') || 'all';
  const demoError = searchParams.get('demo') === 'error';

  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'not_found' | 'error'
  const [temple, setTemple] = useState(null);
  const [services, setServices] = useState([]);
  const [availabilityMap, setAvailabilityMap] = useState({});
  const [availabilityFailed, setAvailabilityFailed] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [availableOnly, setAvailableOnly] = useState(false);

  useEffect(() => {
    setSelectedCategory(searchParams.get('category') || 'all');
  }, [searchParams]);

  const loadCatalog = useCallback(
    async (signal) => {
      if (demoError) {
        setStatus('error');
        return;
      }
      setStatus('loading');
      setAvailabilityMap({});
      setAvailabilityFailed(false);

      try {
        const templeData = await api.get(`/temples/by-slug/${encodeURIComponent(slugParam)}`, { signal });
        if (signal.aborted) return;
        setTemple(templeData);

        const list = await api.get(`/services?templeId=${templeData.id}`, { signal });
        if (signal.aborted) return;
        const active = Array.isArray(list) ? list.filter((s) => s.is_active !== false) : [];
        setServices(active);
        setStatus('ready');

        if (active.length === 0) return;

        const today = getTodayIsoLocal();
        let failedCount = 0;
        const entries = await runWithConcurrency(active, 3, async (svc) => {
          try {
            const avail = await api.get(
              `/services/slot-availability?templeId=${templeData.id}&serviceId=${svc.id}&date=${today}`,
              { signal }
            );
            const slots = Array.isArray(avail?.slots) ? avail.slots : [];
            const totalRemaining = slots.reduce((sum, s) => sum + Number(s.remaining || 0), 0);
            const allSoldOut = slots.length > 0 && slots.every((s) => s.sold_out || Number(s.remaining) === 0);
            const state = allSoldOut ? 'soldOut' : totalRemaining <= 3 ? 'limited' : 'available';
            return [svc.id, { state, remaining: totalRemaining, known: true }];
          } catch {
            failedCount += 1;
            return [svc.id, { state: 'pending', remaining: null, known: false }];
          }
        });

        if (signal.aborted) return;
        setAvailabilityMap(Object.fromEntries(entries));
        if (failedCount === active.length) {
          setAvailabilityFailed(true);
        }
      } catch (err) {
        if (signal.aborted || err?.name === 'AbortError') return;
        if (/not found|404/i.test(err?.message || '')) {
          setTemple(null);
          setStatus('not_found');
        } else {
          setStatus('error');
        }
      }
    },
    [slugParam, demoError]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal);
    return () => controller.abort();
  }, [loadCatalog, reloadNonce]);

  const categories = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const s of services) {
      const cat = typeof s.category === 'string' ? s.category.trim() : '';
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [services]);

  const filteredServices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return services.filter((svc) => {
      if (selectedCategory !== 'all' && svc.category !== selectedCategory) return false;
      if (availableOnly) {
        const info = availabilityMap[svc.id];
        if (info?.known && info.state === 'soldOut') return false;
      }
      if (!q) return true;
      const hay = `${svc.name || ''} ${svc.category || ''} ${svc.deity || ''} ${svc.description || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [services, selectedCategory, availableOnly, availabilityMap, query]);

  function selectCategory(cat) {
    setSelectedCategory(cat);
    const next = new URLSearchParams(searchParams);
    if (cat === 'all') next.delete('category');
    else next.set('category', cat);
    setSearchParams(next, { replace: true });
  }

  function clearFilters() {
    setQuery('');
    setAvailableOnly(false);
    selectCategory('all');
  }

  const templeQuery = buildTempleQuery(slugParam);
  const navItems = useMemo(() => getKovilNavItems(templeSlug), [templeSlug]);
  const homeTo = templeSlug ? `/website/${encodeURIComponent(templeSlug)}` : '/website';

  return (
    <KovilLayout
      temple={temple}
      slug={templeSlug}
      navItems={navItems}
      bookSevaTo={`/sevas${templeQuery}`}
      headerExtra={<ThemeToggle compact className="home-header-theme-toggle" />}
    >
      <div className="page-shell">
        <div className="app-page-head">
          <div>
            <h1 className="app-page-title">{tk('sevas.title')}</h1>
            <p className="app-page-lead">{tk('sevas.lead')}</p>
          </div>
          {status === 'ready' && (
            <span style={{ color: 'var(--muted)', fontSize: '0.9rem', fontWeight: 600 }} className="tabular-nums">
              {filteredServices.length}{' '}
              {filteredServices.length === 1 ? tk('sevas.result_singular') : tk('sevas.results_count')}
            </span>
          )}
        </div>

        {status === 'loading' && (
          <div aria-busy="true" aria-label={tk('state.loading_title')}>
            <div className="temple-card sevas-filter-card">
              <Skeleton width="60%" height={44} />
              <div style={{ display: 'flex', gap: 8 }}>
                <Skeleton width={76} height={44} radius={9999} />
                <Skeleton width={110} height={44} radius={9999} />
                <Skeleton width={96} height={44} radius={9999} />
              </div>
            </div>
            <div className="sevas-catalog-grid">
              <CardSkeleton rows={3} />
              <CardSkeleton rows={3} />
              <CardSkeleton rows={3} />
            </div>
          </div>
        )}

        {status === 'not_found' && (
          <StatePanel
            variant="empty"
            icon="map-pin"
            title={tk('sevas.not_found_title')}
            body={tk('sevas.not_found_body')}
            actionLabel={tk('sevas.back_home')}
            actionTo="/website"
          />
        )}

        {status === 'error' && (
          <StatePanel
            variant="error"
            icon="alert"
            title={tk('sevas.error_title')}
            body={tk('sevas.error_body')}
            actionLabel={tk('common.retry')}
            onAction={() => setReloadNonce((n) => n + 1)}
          />
        )}

        {status === 'ready' && (
          <>
            <section className="temple-card sevas-filter-card" aria-label={tk('sevas.categories_label')}>
              <div className="sevas-search-row">
                <div className="sevas-search-wrap">
                  <label htmlFor="sevas-search-input" className="sr-only">
                    {tk('sevas.search_label')}
                  </label>
                  <span className="sevas-search-icon" aria-hidden="true">
                    <Icon name="search" size={18} />
                  </span>
                  <input
                    id="sevas-search-input"
                    type="search"
                    className="field-input sevas-search-input"
                    placeholder={tk('sevas.search_placeholder')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>

                <div className="sevas-toggle-wrap">
                  <button
                    id="sevas-available-switch"
                    type="button"
                    role="switch"
                    aria-checked={availableOnly}
                    aria-label={tk('sevas.available_today')}
                    className="switch"
                    onClick={() => setAvailableOnly((v) => !v)}
                  />
                  <label htmlFor="sevas-available-switch" style={{ cursor: 'pointer' }}>
                    {tk('sevas.available_today')}
                  </label>
                </div>
              </div>

              {categories.length > 0 && (
                <div className="sevas-chips" role="group" aria-label={tk('sevas.categories_label')}>
                  <button
                    type="button"
                    className="sevas-chip"
                    aria-pressed={selectedCategory === 'all'}
                    onClick={() => selectCategory('all')}
                  >
                    {tk('sevas.all_categories')}
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className="sevas-chip"
                      aria-pressed={selectedCategory === cat}
                      onClick={() => selectCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}

              {availabilityFailed && (
                <p className="inline-notice" style={{ margin: 0, fontSize: '0.86rem' }} role="status">
                  <Icon name="info" size={16} />
                  <span>{tk('sevas.availability_unavailable')}</span>
                </p>
              )}
            </section>

            {filteredServices.length === 0 ? (
              <StatePanel
                variant="empty"
                icon="search"
                title={tk('sevas.empty_title')}
                body={tk('sevas.empty_body')}
                actionLabel={tk('sevas.clear_filters')}
                onAction={clearFilters}
              />
            ) : (
              <div className="sevas-catalog-grid">
                {filteredServices.map((service) => {
                  const motifName = pickSevaMotif(service);
                  const priceText = formatInr(service.price);
                  const avail = availabilityMap[service.id];
                  const badgeState = avail?.known ? avail.state : 'pending';
                  const badgeLabel = avail?.known
                    ? avail.state === 'soldOut'
                      ? undefined
                      : `${avail.remaining} ${tk('sevas.slots_left')}`
                    : tk('sevas.check_slots');

                  return (
                    <article key={service.id} className="temple-card seva-app-card">
                      <div className="seva-app-card-top">
                        <span className="arch-niche arch-niche-sm" aria-hidden="true">
                          <Motif name={motifName} size={22} />
                        </span>
                        <AvailabilityBadge state={badgeState} label={badgeLabel} />
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                        {service.category && <p className="seva-app-card-cat">{service.category}</p>}
                        <h2 className="seva-app-card-title">{service.name}</h2>
                        {service.deity && <p className="seva-app-card-meta">{service.deity}</p>}
                        {service.description && <p className="seva-app-card-desc">{service.description}</p>}
                      </div>

                      <div className="seva-app-card-foot">
                        <div>
                          {priceText && <div className="seva-app-card-price">{priceText}</div>}
                          {service.duration_mins ? (
                            <div className="seva-app-card-dur">
                              <Icon name="clock" size={14} />
                              <span>
                                {service.duration_mins} {tk('home.sevas.mins')}
                              </span>
                            </div>
                          ) : null}
                        </div>

                        <Link
                          to={`/book/${service.id}${templeQuery}`}
                          className="btn btn-primary btn-sm btn-pill"
                        >
                          <span>{tk('sevas.book_cta')}</span>
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <div style={{ marginTop: 22 }}>
              <Link to={homeTo} className="text-link">
                <Icon name="arrow-left" size={16} />
                <span>{tk('sevas.back_home')}</span>
              </Link>
            </div>
          </>
        )}
      </div>
    </KovilLayout>
  );
}
