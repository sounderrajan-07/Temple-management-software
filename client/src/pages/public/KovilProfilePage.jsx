import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useKovilTheme } from '../../context/KovilThemeContext';
import { useToast } from '../../context/ToastContext';
import { createKovilTranslator } from '../../data/kovilTranslations';
import { getKovilNavItems } from '../../lib/kovilNav';
import { getTempleDisplayName } from '../../lib/kovilFormat';
import { DEFAULT_TEMPLE_SLUG, buildTempleQuery } from '../../lib/kovilBooking';
import KovilLayout from '../../components/kovil/KovilLayout';
import KovilAuthDialog from '../../components/kovil/KovilAuthDialog';
import Icon from '../../components/kovil/Icon';
import { ThemeToggle } from '../../components/kovil/Bits';

export default function KovilProfilePage() {
  const [searchParams] = useSearchParams();
  const { user, logout } = useAuth();
  const { lang, setLang } = useI18n();
  const { theme } = useKovilTheme();
  const toast = useToast();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const slugParam = searchParams.get('temple') || DEFAULT_TEMPLE_SLUG;
  const templeSlug = slugParam === DEFAULT_TEMPLE_SLUG ? null : slugParam;
  const templeQuery = buildTempleQuery(slugParam);

  const [temple, setTemple] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);

  const [notifPrefs, setNotifPrefs] = useState({
    booking: true,
    queue: true,
    festival: true,
  });
  const [profileForm, setProfileForm] = useState({
    gotra: '',
    nakshatra: '',
    rashi: '',
    elderly_mode: false,
    family_members: [],
  });
  const [newMember, setNewMember] = useState({ name: '', relation: '' });
  const [langError, setLangError] = useState('');
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get(`/temples/by-slug/${encodeURIComponent(slugParam)}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setTemple(res);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [slugParam]);

  const loadProfile = useCallback(
    async (signal) => {
      if (!user) return;
      try {
        const res = await api.get('/devotee/home', { signal });
        if (signal.aborted) return;
        const prof = res?.profile || {};
        const prefs = prof.notification_prefs || {};
        setNotifPrefs({
          booking: prefs.booking !== false,
          queue: prefs.queue !== false,
          festival: prefs.festival !== false,
        });
        setProfileForm({
          gotra: prof.gotra || '',
          nakshatra: prof.nakshatra || '',
          rashi: prof.rashi || '',
          elderly_mode: Boolean(prof.elderly_mode),
          family_members: Array.isArray(prof.family_members) ? prof.family_members : [],
        });
      } catch {
        // Device settings remain interactive even if profile load fails.
      }
    },
    [user]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile, reloadNonce]);

  async function handleSelectLanguage(nextLang) {
    setLangError('');
    setLang(nextLang);
    if (!user) return;
    try {
      await api.put('/devotee/profile', { preferred_language: nextLang });
    } catch (err) {
      setLangError(err?.message || tk('profile.lang_error'));
    }
  }

  async function handleSavePrefs() {
    if (!user) return;
    setPrefsSaving(true);
    setPrefsError('');
    try {
      await api.put('/devotee/profile', {
        notification_prefs: {
          booking: Boolean(notifPrefs.booking),
          queue: Boolean(notifPrefs.queue),
          festival: Boolean(notifPrefs.festival),
        },
        preferred_language: lang === 'ta' ? 'ta' : 'en',
      });
      toast.push(tk('profile.prefs_saved'), { tone: 'success' });
    } catch (err) {
      setPrefsError(err?.message || tk('profile.save_error'));
    } finally {
      setPrefsSaving(false);
    }
  }

  function handleAddFamilyMember() {
    const name = newMember.name.trim();
    if (!name) return;
    setProfileForm((prev) => ({
      ...prev,
      family_members: [
        ...prev.family_members,
        { id: Date.now(), name, relation: newMember.relation.trim() || 'Family' },
      ],
    }));
    setNewMember({ name: '', relation: '' });
  }

  function handleRemoveFamilyMember(id) {
    setProfileForm((prev) => ({
      ...prev,
      family_members: prev.family_members.filter((m) => m.id !== id),
    }));
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    if (!user) return;
    setProfileSaving(true);
    setProfileError('');
    try {
      await api.put('/devotee/profile', {
        gotra: profileForm.gotra.trim(),
        nakshatra: profileForm.nakshatra.trim(),
        rashi: profileForm.rashi.trim(),
        elderly_mode: Boolean(profileForm.elderly_mode),
        family_members: profileForm.family_members,
        preferred_language: lang === 'ta' ? 'ta' : 'en',
      });
      toast.push(tk('profile.saved_toast'), { tone: 'success' });
    } catch (err) {
      setProfileError(err?.message || tk('profile.save_error'));
    } finally {
      setProfileSaving(false);
    }
  }

  function handleSignOut() {
    logout();
    setNotifPrefs({ booking: true, queue: true, festival: true });
    setProfileForm({ gotra: '', nakshatra: '', rashi: '', elderly_mode: false, family_members: [] });
    toast.push(tk('profile.sign_out_toast'), { tone: 'info' });
  }

  const navItems = useMemo(() => getKovilNavItems(templeSlug), [templeSlug]);
  const templeName = getTempleDisplayName(temple, lang);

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
            <h1 className="app-page-title">{tk('profile.title')}</h1>
            <p className="app-page-lead">{tk('profile.lead')}</p>
          </div>
        </div>

        <div className="account-grid">
          <div className="account-stack">
            {/* Language & Appearance (Always usable signed out!) */}
            <fieldset className="setting-fieldset">
              <legend className="profile-legend">{tk('profile.prefs_legend')}</legend>

              <div className="account-stack" style={{ gap: 18, marginTop: 8 }}>
                <div>
                  <span className="field-label">{tk('profile.lang_label')}</span>
                  <div className="choice-grid" role="group" aria-label={tk('profile.lang_label')}>
                    <button
                      type="button"
                      className="choice-card"
                      aria-pressed={lang === 'en'}
                      onClick={() => handleSelectLanguage('en')}
                    >
                      <Icon name="globe" size={20} />
                      <span>English</span>
                    </button>
                    <button
                      type="button"
                      className="choice-card"
                      aria-pressed={lang === 'ta'}
                      onClick={() => handleSelectLanguage('ta')}
                    >
                      <Icon name="globe" size={20} />
                      <span>தமிழ்</span>
                    </button>
                  </div>
                  <p className="field-hint">{tk('profile.lang_device_note')}</p>
                  {langError && (
                    <div className="inline-error" role="alert" style={{ marginTop: 8 }}>
                      <Icon name="alert" size={18} />
                      <span>{langError}</span>
                    </div>
                  )}
                </div>

                <div>
                  <span className="field-label">{tk('profile.theme_label')}</span>
                  <ThemeToggle compact={false} />
                  <p className="field-hint">{tk('profile.theme_device_note')}</p>
                </div>
              </div>
            </fieldset>

            {/* Notification Preferences */}
            <fieldset className="setting-fieldset">
              <legend className="profile-legend">{tk('profile.notif_legend')}</legend>

              <div style={{ marginTop: 4 }}>
                {[
                  { key: 'booking', label: tk('profile.notif_booking'), desc: tk('profile.notif_booking_desc') },
                  { key: 'queue', label: tk('profile.notif_queue'), desc: tk('profile.notif_queue_desc') },
                  { key: 'festival', label: tk('profile.notif_festival'), desc: tk('profile.notif_festival_desc') },
                ].map((item) => (
                  <div key={item.key} className="account-switch-row">
                    <div className="account-switch-copy">
                      <span id={`lbl-notif-${item.key}`} className="account-switch-label">
                        {item.label}
                      </span>
                      <span className="account-switch-desc">{item.desc}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(notifPrefs[item.key])}
                      aria-labelledby={`lbl-notif-${item.key}`}
                      disabled={!user}
                      className="switch"
                      onClick={() =>
                        setNotifPrefs((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                      }
                    />
                  </div>
                ))}
              </div>

              <p className="field-hint" style={{ margin: '10px 0 0' }}>
                {user ? tk('profile.notif_synced_note') : tk('profile.notif_signed_out_note')}
              </p>

              {prefsError && (
                <div className="inline-error" role="alert" style={{ marginTop: 10 }}>
                  <Icon name="alert" size={18} />
                  <span>{prefsError}</span>
                </div>
              )}

              {user && (
                <div style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-pill"
                    disabled={prefsSaving}
                    onClick={handleSavePrefs}
                  >
                    <Icon name="check" size={18} />
                    <span>{prefsSaving ? tk('profile.saving') : tk('profile.save_prefs')}</span>
                  </button>
                </div>
              )}
            </fieldset>

            {/* Devotee Account & Sankalpa Details */}
            {!user ? (
              <section className="temple-card account-stack" aria-labelledby="profile-account-heading">
                <h2 id="profile-account-heading" className="account-section-title">
                  {tk('profile.signed_out_title')}
                </h2>
                <p className="account-section-lead" style={{ margin: 0 }}>
                  {tk('profile.signed_out_body')}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <button type="button" className="btn btn-primary btn-pill" onClick={() => setAuthOpen(true)}>
                    <Icon name="log-in" size={18} />
                    <span>{tk('common.sign_in')}</span>
                  </button>
                </div>
                <p className="field-hint" style={{ margin: 0 }}>
                  {tk('profile.register_temple_note')}
                </p>
              </section>
            ) : (
              <form className="temple-card account-stack" noValidate onSubmit={handleSaveProfile}>
                <div className="account-record-top">
                  <h2 className="account-section-title">{tk('profile.account_legend')}</h2>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm btn-pill"
                    onClick={handleSignOut}
                  >
                    <Icon name="log-out" size={16} />
                    <span>{tk('common.sign_out')}</span>
                  </button>
                </div>

                <div className="profile-readonly-box">
                  <div>
                    <div className="account-meta-label">{tk('profile.account_name')}</div>
                    <div className="account-meta-val">{user.full_name || '—'}</div>
                  </div>
                  <div>
                    <div className="account-meta-label">{tk('profile.account_email')}</div>
                    <div className="account-meta-val">{user.email || '—'}</div>
                  </div>
                  <div>
                    <div className="account-meta-label">{tk('profile.account_phone')}</div>
                    <div className="account-meta-val tabular-nums">{user.phone || '—'}</div>
                  </div>
                  <div>
                    <div className="account-meta-label">{tk('profile.account_temple')}</div>
                    <div className="account-meta-val">{templeName || `#${user.temple_id || 1}`}</div>
                  </div>
                </div>

                <h3 className="account-section-title" style={{ fontSize: '1.15rem', marginTop: 6 }}>
                  {tk('profile.sankalpa_legend')}
                </h3>

                <div className="profile-form-grid profile-form-grid-3">
                  <div>
                    <label htmlFor="prof-gotra" className="field-label">{tk('profile.gotra')}</label>
                    <input
                      id="prof-gotra"
                      type="text"
                      className="field-input"
                      value={profileForm.gotra}
                      onChange={(e) => setProfileForm((p) => ({ ...p, gotra: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-nakshatra" className="field-label">{tk('profile.nakshatra')}</label>
                    <input
                      id="prof-nakshatra"
                      type="text"
                      className="field-input"
                      value={profileForm.nakshatra}
                      onChange={(e) => setProfileForm((p) => ({ ...p, nakshatra: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-rashi" className="field-label">{tk('profile.rashi')}</label>
                    <input
                      id="prof-rashi"
                      type="text"
                      className="field-input"
                      value={profileForm.rashi}
                      onChange={(e) => setProfileForm((p) => ({ ...p, rashi: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="account-switch-row" style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  <div className="account-switch-copy">
                    <span id="lbl-elderly" className="account-switch-label">{tk('profile.elderly_mode')}</span>
                    <span className="account-switch-desc">{tk('profile.elderly_mode_desc')}</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={profileForm.elderly_mode}
                    aria-labelledby="lbl-elderly"
                    className="switch"
                    onClick={() => setProfileForm((p) => ({ ...p, elderly_mode: !p.elderly_mode }))}
                  />
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  <h3 className="account-section-title" style={{ fontSize: '1.08rem', marginBottom: 10 }}>
                    {tk('profile.family_title')}
                  </h3>

                  {profileForm.family_members.length === 0 ? (
                    <p className="field-hint" style={{ margin: '0 0 10px' }}>{tk('profile.family_empty')}</p>
                  ) : (
                    <div className="account-stack" style={{ gap: 8, marginBottom: 12 }}>
                      {profileForm.family_members.map((m) => (
                        <div key={m.id || m.name} className="profile-family-item">
                          <div>
                            <strong style={{ color: 'var(--ink)' }}>{m.name}</strong>
                            {m.relation && (
                              <span style={{ color: 'var(--muted)', fontSize: '0.86rem' }}> · {m.relation}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm btn-pill"
                            onClick={() => handleRemoveFamilyMember(m.id)}
                          >
                            {tk('profile.family_remove')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="profile-form-grid profile-form-grid-2">
                    <div>
                      <label htmlFor="prof-fam-name" className="field-label">{tk('profile.family_name')}</label>
                      <input
                        id="prof-fam-name"
                        type="text"
                        className="field-input"
                        value={newMember.name}
                        onChange={(e) => setNewMember((m) => ({ ...m, name: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label htmlFor="prof-fam-rel" className="field-label">{tk('profile.family_relation')}</label>
                      <input
                        id="prof-fam-rel"
                        type="text"
                        className="field-input"
                        value={newMember.relation}
                        onChange={(e) => setNewMember((m) => ({ ...m, relation: e.target.value }))}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm btn-pill"
                    style={{ marginTop: 10 }}
                    onClick={handleAddFamilyMember}
                  >
                    <Icon name="plus" size={16} />
                    <span>{tk('profile.family_add')}</span>
                  </button>
                </div>

                {profileError && (
                  <div className="inline-error" role="alert">
                    <Icon name="alert" size={18} />
                    <span>{profileError}</span>
                  </div>
                )}

                <div>
                  <button type="submit" className="btn btn-primary btn-lg btn-pill" disabled={profileSaving}>
                    <Icon name="check" size={18} />
                    <span>{profileSaving ? tk('profile.saving') : tk('profile.save_profile')}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Saved Settings Summary */}
          <aside className="temple-card account-stack" aria-labelledby="profile-summary-heading">
            <h2 id="profile-summary-heading" className="account-section-title" style={{ fontSize: '1.15rem' }}>
              {tk('profile.summary_title')}
            </h2>

            <dl className="profile-summary-dl">
              <div className="profile-summary-row">
                <dt>{tk('profile.lang_label')}</dt>
                <dd>{lang === 'ta' ? 'தமிழ்' : 'English'}</dd>
              </div>
              <div className="profile-summary-row">
                <dt>{tk('profile.theme_label')}</dt>
                <dd>{theme === 'night' ? tk('theme.night') : tk('theme.sandal')}</dd>
              </div>
              <div className="profile-summary-row">
                <dt>{tk('profile.notif_booking')}</dt>
                <dd>{user ? (notifPrefs.booking ? (lang === 'ta' ? 'இயக்கம்' : 'On') : (lang === 'ta' ? 'நிறுத்தம்' : 'Off')) : '—'}</dd>
              </div>
              <div className="profile-summary-row">
                <dt>{tk('profile.notif_queue')}</dt>
                <dd>{user ? (notifPrefs.queue ? (lang === 'ta' ? 'இயக்கம்' : 'On') : (lang === 'ta' ? 'நிறுத்தம்' : 'Off')) : '—'}</dd>
              </div>
              <div className="profile-summary-row">
                <dt>{tk('profile.notif_festival')}</dt>
                <dd>{user ? (notifPrefs.festival ? (lang === 'ta' ? 'இயக்கம்' : 'On') : (lang === 'ta' ? 'நிறுத்தம்' : 'Off')) : '—'}</dd>
              </div>
            </dl>

            <div className="inline-notice" style={{ fontSize: '0.84rem' }}>
              <Icon name="info" size={16} />
              <span>
                <strong>{tk('profile.summary_device')}:</strong> {tk('profile.theme_label')}
                <br />
                <strong>{tk('profile.summary_account')}:</strong>{' '}
                {user
                  ? `${tk('profile.lang_label')}, ${tk('profile.notif_legend')}, ${tk('profile.gotra')}`
                  : tk('profile.summary_not_synced')}
              </span>
            </div>
          </aside>
        </div>
      </div>

      <KovilAuthDialog
        open={authOpen}
        templeId={temple?.id}
        templeSlug={slugParam}
        templeName={templeName}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={() => setReloadNonce((n) => n + 1)}
      />
    </KovilLayout>
  );
}
