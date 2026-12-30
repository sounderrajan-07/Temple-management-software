import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, Drawer, EmptyState, FormField, StatusBadge } from '../../components/ui';

export default function WebsiteManagePage() {
  const toast = useToast();
  const [settings, setSettings] = useState(null);
  const [messages, setMessages] = useState([]);
  const [media, setMedia] = useState([]);
  const [newMedia, setNewMedia] = useState({ category: 'temple', url: '/images/temple-hero.png', title_en: '', title_ta: '', alt_en: '', alt_ta: '', crop_focus: 'center', is_hero: false });
  const [previewOpen, setPreviewOpen] = useState(false);

  function loadMedia() {
    api.get('/media').then(setMedia).catch(() => {});
  }

  useEffect(() => {
    api.get('/admin/settings').then((res) => setSettings(res.settings)).catch(() => {});
    api.get('/communications/messages').then(setMessages).catch(() => {});
    loadMedia();
  }, []);

  async function addMediaItem(e) {
    e.preventDefault();
    try {
      await api.post('/admin/media', newMedia);
      setNewMedia({ category: 'temple', url: '/images/temple-hero.png', title_en: '', title_ta: '', alt_en: '', alt_ta: '', crop_focus: 'center', is_hero: false });
      loadMedia();
      toast.push('Media added to Temple Library', { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Failed to add media', { tone: 'error' });
    }
  }

  async function setAsHero(id) {
    await api.patch(`/admin/media/${id}`, { is_hero: true }).catch(() => {});
    loadMedia();
    toast.push('Updated website hero image', { tone: 'success' });
  }

  async function deleteMedia(id) {
    await api.delete(`/admin/media/${id}`).catch(() => {});
    loadMedia();
  }

  if (!settings) return <div className="p-8 text-on-surface-variant" role="status">Loading website settings...</div>;

  const wm = settings.website_mobile || {};
  const prof = settings.profile || {};
  const tim = settings.timings || {};
  const previewBg = wm.theme_color || '#7A1F2B';
  const previewNeedsDarkText = ['#e8751a', '#e05a1e', '#d4a017', '#c9a227'].includes(String(previewBg).toLowerCase());

  async function publishChanges() {
    try {
      await Promise.all([
        api.put('/admin/settings/website_mobile', wm),
        api.put('/admin/settings/profile', { history_about: prof.history_about }),
        api.put('/admin/settings/timings', { darshan_sessions: tim.darshan_sessions }),
      ]);
      toast.push('Website & Mobile changes published', { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Publish failed', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Public Website &amp; Mobile Management</h1>
          <p className="text-body-md text-on-surface-variant">
            Edit homepage content, timings, section visibility, enquiry inbox, and preview before publishing
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="md" icon="visibility" onClick={() => setPreviewOpen(true)}>
            Preview Before Publish
          </Button>
          <Button variant="primary" size="md" icon="publish" onClick={publishChanges}>
            Publish Changes
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-title-lg">Homepage Content &amp; Sections</h2>
            <StatusBadge status={wm.published ? 'confirmed' : 'draft'} label={wm.published ? 'Published' : 'Unpublished'} />
          </div>
          <FormField label="Temple About / History (Homepage)">
            <textarea
              rows={3}
              value={prof.history_about || ''}
              onChange={(e) => setSettings({ ...settings, profile: { ...prof, history_about: e.target.value } })}
              className="w-full px-3 py-2 rounded border border-outline"
            />
          </FormField>
          <FormField label="Darshan Timings Banner">
            <input
              type="text"
              value={tim.darshan_sessions || ''}
              onChange={(e) => setSettings({ ...settings, timings: { ...tim, darshan_sessions: e.target.value } })}
              className="w-full min-h-[44px] px-3 py-2 rounded border border-outline"
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            {[
              ['published', 'Website Live / Published'],
              ['show_poojas', 'Show Poojas Catalog'],
              ['show_festivals', 'Show Festivals Section'],
              ['show_gallery', 'Show Photo Gallery'],
              ['show_announcements', 'Show Announcements'],
              ['enquiry_form_enabled', 'Enquiry Form Active'],
              ['online_booking_visible', 'Online Pooja Booking'],
              ['online_donation_visible', 'Online 80G Donations'],
            ].map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2 p-2.5 min-h-[44px] rounded bg-surface-container-low border border-outline-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(wm[k])}
                  onChange={(e) => setSettings({ ...settings, website_mobile: { ...wm, [k]: e.target.checked } })}
                  className="w-4 h-4 accent-primary shrink-0"
                />
                <span className="text-body-md">{lbl}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">
            Website Enquiry Inbox (<span className="tabular-nums">{messages.length}</span>)
          </h2>
          <div className="divide-y divide-outline-variant max-h-96 overflow-y-auto">
            {messages.length ? messages.map((m) => (
              <div key={m.id} className="py-3 flex flex-col gap-1">
                <div className="flex justify-between items-center gap-2">
                  <span className="font-medium text-on-surface min-w-0 break-words">{m.subject}</span>
                  <StatusBadge status={m.status === 'open' ? 'pending' : 'confirmed'} label={m.status} />
                </div>
                <div className="text-label-sm text-on-surface-variant break-words">{m.devotee_name} • {m.message}</div>
              </div>
            )) : (
              <div className="py-2">
                <EmptyState
                  title="No website enquiries yet"
                  description="Messages submitted through the public website enquiry form will appear here."
                />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Media Library Manager */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-lg">Temple Media Library (Hero, Deity, Festival, Annadhanam &amp; Posters)</h2>
            <p className="text-label-sm text-on-surface-variant">Bilingual Tamil + English alt text &amp; crop focus synced to Public Website &amp; Mobile</p>
          </div>
        </div>
        <form onSubmit={addMediaItem} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-md bg-surface-container-low border border-outline-variant">
          <select aria-label="Media category" value={newMedia.category} onChange={(e) => setNewMedia({ ...newMedia, category: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest">
            <option value="temple">Temple / Gopuram</option>
            <option value="deity">Deity / Sanctum</option>
            <option value="festival">Festival</option>
            <option value="priest">Priest</option>
            <option value="annadhanam">Annadhanam</option>
            <option value="poster">Poster</option>
          </select>
          <input aria-label="Image URL" type="text" placeholder="Image URL (e.g. /images/temple-hero.png)" value={newMedia.url} onChange={(e) => setNewMedia({ ...newMedia, url: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest" required />
          <input aria-label="Title (English)" type="text" placeholder="Title (English) *" value={newMedia.title_en} onChange={(e) => setNewMedia({ ...newMedia, title_en: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest" required />
          <input aria-label="Title (Tamil)" type="text" placeholder="Title (Tamil / தமிழ்)" value={newMedia.title_ta} onChange={(e) => setNewMedia({ ...newMedia, title_ta: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest" />
          <input aria-label="Alt Text (English)" type="text" placeholder="Alt Text (English)" value={newMedia.alt_en} onChange={(e) => setNewMedia({ ...newMedia, alt_en: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest" />
          <input aria-label="Alt Text (Tamil)" type="text" placeholder="Alt Text (Tamil / தமிழ்)" value={newMedia.alt_ta} onChange={(e) => setNewMedia({ ...newMedia, alt_ta: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest" />
          <select aria-label="Crop focus" value={newMedia.crop_focus} onChange={(e) => setNewMedia({ ...newMedia, crop_focus: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded border border-outline bg-surface-container-lowest">
            <option value="center">Crop: Center</option>
            <option value="top">Crop: Top</option>
            <option value="bottom">Crop: Bottom</option>
          </select>
          <Button type="submit" variant="primary" size="md" icon="add_photo_alternate">Add Media</Button>
        </form>
        {media.length ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {media.map((m) => (
              <div key={m.id} className="rounded-md border border-outline-variant overflow-hidden bg-surface-container-lowest flex flex-col justify-between">
                <img src={m.url} alt={m.alt_en} className={`w-full h-36 object-cover object-${m.crop_focus || 'center'}`} />
                <div className="p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-label-sm uppercase text-primary-text font-semibold break-words">{m.category}</span>
                    {m.is_hero && <span className="px-2 py-0.5 rounded bg-status-confirmed-bg text-status-confirmed text-[10px] font-semibold shrink-0">HERO</span>}
                  </div>
                  <div className="font-title text-label-lg break-words">{m.title_en}</div>
                  {m.title_ta && <div className="text-label-sm text-on-surface-variant break-words">{m.title_ta}</div>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {!m.is_hero && (
                      <Button variant="outline" size="sm" onClick={() => setAsHero(m.id)}>Set Hero</Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => deleteMedia(m.id)}>Delete</Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No temple media added yet"
            description="Add hero, deity, festival, or poster images with bilingual alt text using the form above to build the media library."
          />
        )}
      </section>

      <Drawer open={previewOpen} onClose={() => setPreviewOpen(false)} title="Public Website Preview">
        <div className="flex flex-col gap-4 p-4 rounded-md bg-surface border border-outline-variant">
          <div className={`p-4 rounded ${previewNeedsDarkText ? 'text-charcoal' : 'text-on-dark'}`} style={{ backgroundColor: previewBg }}>
            <div className="font-display text-headline-md">{prof.name}</div>
            <div className="text-label-md opacity-90">{prof.name_local}</div>
          </div>
          <div className="text-body-md">{prof.history_about || 'Welcome to our sacred temple portal.'}</div>
          <div className="text-label-md tabular-nums text-on-surface-variant">Timings: {tim.darshan_sessions}</div>
          <div className="flex flex-wrap gap-1.5">
            {wm.show_poojas && <StatusBadge status="confirmed" label="Poojas Visible" />}
            {wm.show_festivals && <StatusBadge status="confirmed" label="Festivals Visible" />}
            {wm.online_donation_visible && <StatusBadge status="confirmed" label="80G Donations Visible" />}
          </div>
        </div>
      </Drawer>
    </div>
  );
}
