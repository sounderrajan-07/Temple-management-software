import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { getKovilNavItems } from '../../lib/kovilNav';
import { createKovilTranslator } from '../../data/kovilTranslations';
import { getUpcomingFestival, parseTimingsSessions } from '../../lib/kovilFormat';
import { buildTempleQuery } from '../../lib/kovilBooking';
import KovilLayout from '../../components/kovil/KovilLayout';
import Icon from '../../components/kovil/Icon';
import { CardSkeleton, Skeleton, StatePanel, ThemeToggle } from '../../components/kovil/Bits';
import HomeHero from '../../components/kovil/home/HomeHero';
import HomeTodaySection from '../../components/kovil/home/HomeTodaySection';
import HomeSevasSection from '../../components/kovil/home/HomeSevasSection';
import {
  HomeClosingCta,
  HomeFaqSection,
  HomeHowItWorks,
  HomeVisitSection,
} from '../../components/kovil/home/HomeFaqAndVisit';
import HomeEnquiryDialog from '../../components/kovil/home/HomeEnquiryDialog';

function scrollAndFocusTarget(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  const heading = el.querySelector('[data-focus-target]') || el;
  if (heading instanceof HTMLElement) {
    heading.focus({ preventScroll: true });
  }
}

export default function KovilHomePage() {
  const { slug } = useParams();
  const { pathname, search } = useLocation();
  const { lang } = useI18n();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const targetSlug = slug || 'kapaleeshwarar';
  const routePrefix = pathname.startsWith('/t/') ? '/t' : '/website';
  const demoError = useMemo(() => new URLSearchParams(search).get('demo') === 'error', [search]);

  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'not_found' | 'error'
  const [temple, setTemple] = useState(null);
  const [services, setServices] = useState([]);
  const [festivals, setFestivals] = useState([]);
  const [darshan, setDarshan] = useState(null);
  const [details, setDetails] = useState({ priests: [], live_stream_url: '', hero_video_url: '' });
  const [panchangam, setPanchangam] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [platformConfig, setPlatformConfig] = useState(null);
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const loadData = useCallback(
    async (signal) => {
      if (demoError) {
        setStatus('error');
        return;
      }

      setStatus('loading');
      try {
        const templeData = await api.get(`/temples/by-slug/${encodeURIComponent(targetSlug)}`, { signal });
        if (signal.aborted) return;
        setTemple(templeData);

        const tid = templeData.id;
        // Load all secondary sources via allSettled so a slow/failed optional endpoint never blanks Home.
        const [
          svcRes,
          festRes,
          truthRes,
          detailsRes,
          panchRes,
          annRes,
          cfgRes,
        ] = await Promise.allSettled([
          api.get(`/services?templeId=${tid}`, { signal }),
          api.get(`/festivals?templeId=${tid}`, { signal }),
          api.get(`/live-truth?templeId=${tid}`, { signal }),
          api.get(`/public/temple-details?templeId=${tid}`, { signal }),
          api.get(`/panchangam?templeId=${tid}`, { signal }),
          api.get(`/communications/announcements?templeId=${tid}`, { signal }),
          api.get('/public/platform-config', { signal }),
        ]);

        if (signal.aborted) return;

        setServices(
          svcRes.status === 'fulfilled' && Array.isArray(svcRes.value)
            ? svcRes.value.filter((s) => s.is_active !== false)
            : []
        );
        setFestivals(
          festRes.status === 'fulfilled' && Array.isArray(festRes.value)
            ? festRes.value
            : []
        );
        setDarshan(truthRes.status === 'fulfilled' ? truthRes.value?.darshan || null : null);
        setDetails(
          detailsRes.status === 'fulfilled' && detailsRes.value
            ? detailsRes.value
            : { priests: [], live_stream_url: '', hero_video_url: '' }
        );
        setPanchangam(panchRes.status === 'fulfilled' ? panchRes.value || null : null);
        setAnnouncements(
          annRes.status === 'fulfilled' && Array.isArray(annRes.value)
            ? annRes.value
            : []
        );
        setPlatformConfig(cfgRes.status === 'fulfilled' ? cfgRes.value || null : null);
        setStatus('ready');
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
    [targetSlug, demoError]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData, reloadNonce]);

  // Poll live darshan truth every 30s once temple is ready (skipped under ?demo=error).
  useEffect(() => {
    if (status !== 'ready' || !temple?.id || demoError) return undefined;
    const controller = new AbortController();
    const tid = temple.id;
    const timer = setInterval(() => {
      api
        .get(`/live-truth?templeId=${tid}`, { signal: controller.signal })
        .then((res) => {
          if (!controller.signal.aborted && res?.darshan) {
            setDarshan(res.darshan);
          }
        })
        .catch(() => {});
    }, 30000);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [status, temple?.id, demoError]);

  const navItems = useMemo(
    () => getKovilNavItems(slug, routePrefix),
    [slug, routePrefix]
  );

  const sessions = useMemo(
    () => parseTimingsSessions(temple?.timings, lang),
    [temple?.timings, lang]
  );

  const upcomingFestival = useMemo(
    () => getUpcomingFestival(festivals),
    [festivals]
  );

  const templeQuery = buildTempleQuery(slug);
  const bookTo = `/sevas${templeQuery}`;

  const maintenanceBanner =
    platformConfig?.maintenance_mode && platformConfig?.maintenance_banner
      ? platformConfig.maintenance_banner
      : '';
  const platformNotice =
    platformConfig?.announcement_banner?.enabled && platformConfig?.announcement_banner?.text
      ? platformConfig.announcement_banner.text
      : '';

  const isWebsiteDisabled =
    status === 'ready' &&
    temple &&
    Array.isArray(temple.enabled_modules) &&
    !temple.enabled_modules.includes('website');

  return (
    <KovilLayout
      temple={temple}
      slug={slug}
      navItems={navItems}
      bookSevaTo={bookTo}
      headerExtra={<ThemeToggle compact className="home-header-theme-toggle" />}
    >
      <div className="page-shell">
        {status === 'loading' && (
          <div className="home-skeleton-stack" aria-busy="true" aria-label={tk('state.loading_title')}>
            <Skeleton width="62%" height={44} />
            <Skeleton width="44%" height={20} />
            <div className="home-today-grid">
              <CardSkeleton rows={4} />
              <CardSkeleton rows={4} />
            </div>
            <div className="home-sevas-grid">
              <CardSkeleton rows={3} />
              <CardSkeleton rows={3} />
              <CardSkeleton rows={3} />
            </div>
          </div>
        )}

        {status === 'not_found' && (
          <div style={{ paddingBlock: 40 }}>
            <StatePanel
              variant="empty"
              icon="map-pin"
              title={tk('home.not_found_title')}
              body={tk('home.not_found_body')}
              actionLabel={tk('home.not_found_cta')}
              actionTo="/website"
            />
          </div>
        )}

        {status === 'error' && (
          <div style={{ paddingBlock: 40 }}>
            <StatePanel
              variant="error"
              icon="alert"
              title={tk('home.error_title')}
              body={tk('home.error_body')}
              actionLabel={tk('common.retry')}
              onAction={() => setReloadNonce((n) => n + 1)}
            />
          </div>
        )}

        {status === 'ready' && temple?.maintenance_note && (
          <div style={{ paddingBlock: 40 }}>
            <StatePanel
              variant="empty"
              icon="alert"
              title={temple.name}
              body={temple.maintenance_note}
            />
          </div>
        )}

        {isWebsiteDisabled && !temple?.maintenance_note && (
          <div style={{ paddingBlock: 40 }}>
            <StatePanel
              variant="empty"
              icon="info"
              title={tk('home.disabled_title')}
              body={tk('home.disabled_body')}
            />
          </div>
        )}

        {status === 'ready' && !temple?.maintenance_note && !isWebsiteDisabled && (
          <div className="home-marketing">
            {maintenanceBanner && (
              <div className="home-notice-strip home-notice-strip-warning" role="status">
                <Icon name="alert" size={18} />
                <span>
                  <strong>{tk('home.today.maintenance_label')}:</strong> {maintenanceBanner}
                </span>
              </div>
            )}

            {platformNotice && (
              <div className="home-notice-strip" role="status">
                <Icon name="info" size={18} />
                <span>{platformNotice}</span>
              </div>
            )}

            <HomeHero
              temple={temple}
              sessions={sessions}
              upcomingFestival={upcomingFestival}
              lang={lang}
              tk={tk}
              bookTo={bookTo}
              onJumpTo={scrollAndFocusTarget}
            />

            <HomeTodaySection
              sessions={sessions}
              darshan={darshan}
              panchangam={panchangam}
              upcomingFestival={upcomingFestival}
              announcements={announcements}
              lang={lang}
              tk={tk}
            />

            <HomeSevasSection services={services} tk={tk} bookTo={bookTo} templeQuery={templeQuery} />

            <HomeHowItWorks tk={tk} />

            <HomeVisitSection
              temple={temple}
              sessions={sessions}
              darshan={darshan}
              priests={details?.priests || []}
              platformConfig={platformConfig}
              slug={slug}
              tk={tk}
              onOpenEnquiry={() => setEnquiryOpen(true)}
            />

            <HomeFaqSection tk={tk} />

            <HomeClosingCta
              temple={temple}
              sessions={sessions}
              tk={tk}
              bookTo={bookTo}
              onJumpTo={scrollAndFocusTarget}
            />
          </div>
        )}
      </div>

      <HomeEnquiryDialog
        open={enquiryOpen}
        templeId={temple?.id}
        tk={tk}
        onClose={() => setEnquiryOpen(false)}
      />
    </KovilLayout>
  );
}
