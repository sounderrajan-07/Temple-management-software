import React, { useEffect, useState } from 'react';
import { api } from '../api';

const SECTIONS = [
  { id: 'branding', label: '1. Branding' },
  { id: 'modules', label: '2. Modules' },
  { id: 'limits', label: '3. Limits & Quotas' },
  { id: 'localization', label: '4. Localization' },
  { id: 'receipt_tax', label: '5. Receipt & Tax' },
  { id: 'payment', label: '6. Payment Setup' },
  { id: 'communication', label: '7. Communication' },
  { id: 'data_tools', label: '8. Data Tools' },
];

const QUOTA_META = [
  { key: 'max_devotees', label: 'Max Devotees', behavior: 'Hard stop on new devotee registration & CSV import' },
  { key: 'max_staff', label: 'Max Staff Users', behavior: 'Hard stop on adding staff accounts' },
  { key: 'max_terminals', label: 'Counter Terminals', behavior: 'Hard stop on simultaneous counter sessions' },
  { key: 'max_services', label: 'Poojas / Services', behavior: 'Hard stop on adding new services' },
  { key: 'max_storage_mb', label: 'Storage (MB)', behavior: 'Hard stop on media/document uploads' },
  { key: 'max_sms_credits', label: 'SMS Credits / mo', behavior: 'Hard stop on SMS alerts' },
  { key: 'max_whatsapp_credits', label: 'WhatsApp Credits / mo', behavior: 'Hard stop on WhatsApp templates' },
  { key: 'max_monthly_bookings', label: 'Monthly Bookings', behavior: 'Hard stop on new bookings for current month' },
];

// Minimal zero-dependency ZIP builder (Store method) for real .zip export
function buildZipBlob(filesMap) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c;
  }
  const crc32 = (buf) => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  for (const [name, content] of Object.entries(filesMap)) {
    const nameBytes = encoder.encode(name);
    const dataBytes = encoder.encode(content);
    const crc = crc32(dataBytes);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, dataBytes.length, true);
    local.setUint32(22, dataBytes.length, true);
    local.setUint16(26, nameBytes.length, true);

    parts.push(new Uint8Array(local.buffer), nameBytes, dataBytes);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, dataBytes.length, true);
    cd.setUint32(24, dataBytes.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);

    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + dataBytes.length;
  }

  const centralSize = central.reduce((s, b) => s + b.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, Object.keys(filesMap).length, true);
  eocd.setUint16(10, Object.keys(filesMap).length, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);

  return new Blob([...parts, ...central, new Uint8Array(eocd.buffer)], { type: 'application/zip' });
}

function parseSimpleCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}

function swatchTextClass(hex) {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 'text-white';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 135 ? 'text-[#2a1810]' : 'text-white';
}

export default function TempleCustomizationTab({ templeId, onSaved }) {
  const [sec, setSec] = useState('branding');
  const [cfg, setCfg] = useState(null);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [newSecretKey, setNewSecretKey] = useState('');
  const [newCat, setNewCat] = useState('');
  const [csvEntity, setCsvEntity] = useState('devotees');
  const [csvRows, setCsvRows] = useState([]);
  const [csvResult, setCsvResult] = useState(null);
  const [archiveConfirm, setArchiveConfirm] = useState('');
  const [archiveReason, setArchiveReason] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function load() {
    api.get(`/super/temples/${templeId}/customization`).then(setCfg).catch((e) => setError(e.message));
  }

  useEffect(() => {
    load();
  }, [templeId]);

  if (!cfg) return <div className="p-6 text-on-surface-variant">Loading customization settings...</div>;

  async function savePayload(payload, msg = 'Saved & audit logged.') {
    setError('');
    try {
      await api.put(`/super/temples/${templeId}/customization`, payload);
      load();
      if (onSaved) onSaved();
      showToast(msg);
    } catch (err) {
      setError(err.message);
    }
  }

  async function resetSection(section) {
    setError('');
    try {
      await api.post(`/super/temples/${templeId}/customization/reset`, { section });
      load();
      if (onSaved) onSaved();
      showToast(`Reset ${section} to plan default.`);
    } catch (err) {
      setError(err.message);
    }
  }

  function handleFileDataUrl(field, e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCfg((prev) => ({ ...prev, branding: { ...prev.branding, [field]: reader.result } }));
    };
    reader.readAsDataURL(file);
  }

  function toggleModule(key) {
    const exists = cfg.enabled_modules.includes(key);
    const next = exists ? cfg.enabled_modules.filter((m) => m !== key) : [...cfg.enabled_modules, key];
    setCfg({ ...cfg, enabled_modules: next });
  }

  function downloadCsvTemplate() {
    const content =
      csvEntity === 'devotees'
        ? 'full_name,phone,email,gotra,nakshatra,preferred_language\nRama Sharma,+91 98400 99999,rama@example.com,Bharadwaja,Rohini,en\n'
        : 'name,category,deity,duration_mins,price\nSahasranama Archana,Archana,Lord Shiva,30,351\n';
    const blob = new Blob([content], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${csvEntity}-template.csv`;
    a.click();
  }

  function handleCsvFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvRows(parseSimpleCsv(String(reader.result)));
      setCsvResult(null);
    };
    reader.readAsText(file);
  }

  async function runCsvImport() {
    setError('');
    try {
      const res = await api.post(`/super/temples/${templeId}/customization/import-csv`, {
        entity: csvEntity,
        rows: csvRows,
      });
      setCsvResult(res);
      load();
      showToast(`Imported ${res.importedCount} ${csvEntity}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleExportZip() {
    const res = await api.get(`/super/temples/${templeId}/customization/export`);
    const zipBlob = buildZipBlob(res.files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zipBlob);
    a.download = `${cfg.slug}-temple-export.zip`;
    a.click();
    showToast('Temple data ZIP exported.');
  }

  async function handleResetDemo() {
    if (!window.confirm(`Reset demo/sample data for "${cfg.slug}"? Financial ledger records remain protected.`)) {
      return;
    }
    setError('');
    try {
      await api.post(`/super/temples/${templeId}/customization/reset-demo`, {
        confirm: true,
        confirm_slug: cfg.slug,
      });
      load();
      if (onSaved) onSaved();
      showToast('Demo/sample data reset for this temple.');
    } catch (err) {
      setError(err.message);
      showToast(err.message);
    }
  }

  async function handleArchive() {
    setError('');
    try {
      await api.post(`/super/temples/${templeId}/customization/archive`, {
        confirm_name: archiveConfirm,
        reason: archiveReason,
      });
      setArchiveConfirm('');
      setArchiveReason('');
      load();
      if (onSaved) onSaved();
      showToast('Temple archived.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRestore() {
    await api.post(`/super/temples/${templeId}/customization/restore`, {});
    load();
    if (onSaved) onSaved();
    showToast('Temple restored.');
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              onClick={() => setSec(s.id)}
              className={`min-h-[44px] px-3.5 py-2 rounded-DEFAULT text-label-md transition ${
                sec === s.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        {toast && <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
      </div>

      {error && (
        <div className="p-3 rounded-DEFAULT bg-error-container text-on-error-container text-body-md">{error}</div>
      )}

      {/* 1. Branding */}
      {sec === 'branding' && (
        <div className="portal-card p-6 flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-lg">Branding &amp; Domain</h3>
            <button onClick={() => resetSection('branding')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Logo Upload (or URL)</label>
              <input aria-label="Logo Upload (or URL)" type="file" accept="image/*" onChange={(e) => handleFileDataUrl('logo_url', e)} className="w-full text-body-md text-on-surface-variant mb-2 file:mr-3 file:min-h-[44px] file:px-3 file:py-2 file:rounded-DEFAULT file:border file:border-outline file:bg-surface-container-low file:text-ink file:text-label-md file:font-semibold hover:file:bg-surface-container file:cursor-pointer" />
              <input
                type="text"
                value={cfg.branding.logo_url || ''}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, logo_url: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Favicon Upload (or URL)</label>
              <input aria-label="Favicon Upload (or URL)" type="file" accept="image/*" onChange={(e) => handleFileDataUrl('favicon_url', e)} className="w-full text-body-md text-on-surface-variant mb-2 file:mr-3 file:min-h-[44px] file:px-3 file:py-2 file:rounded-DEFAULT file:border file:border-outline file:bg-surface-container-low file:text-ink file:text-label-md file:font-semibold hover:file:bg-surface-container file:cursor-pointer" />
              <input
                type="text"
                value={cfg.branding.favicon_url || ''}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, favicon_url: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Primary Colour (Plan default: #E8751A)</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={cfg.branding.primary_color || '#E8751A'}
                  onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, primary_color: e.target.value } })}
                  className="w-12 h-11 rounded border border-outline ring-1 ring-outline/60 ring-offset-2 ring-offset-surface cursor-pointer"
                />
                <span className="font-mono text-label-md">{cfg.branding.primary_color}</span>
              </div>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Secondary Colour (Plan default: #7A1F2B)</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={cfg.branding.secondary_color || '#7A1F2B'}
                  onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, secondary_color: e.target.value } })}
                  className="w-12 h-11 rounded border border-outline ring-1 ring-outline/60 ring-offset-2 ring-offset-surface cursor-pointer"
                />
                <span className="font-mono text-label-md">{cfg.branding.secondary_color}</span>
              </div>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Website Theme</label>
              <select aria-label="Website Theme"
                value={cfg.branding.theme || 'sacred-ivory'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, theme: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="sacred-ivory">Sacred Ivory (Default)</option>
                <option value="sandalwood-classic">Sandalwood Classic</option>
                <option value="temple-stone">Temple Stone &amp; Gold</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Subdomain / Slug</label>
              <input aria-label="Subdomain / Slug"
                type="text"
                value={cfg.slug}
                onChange={(e) => setCfg({ ...cfg, slug: e.target.value })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              />
              <div className="text-label-sm text-on-surface-variant mt-1">
                Note: Changing slug updates /website/{cfg.slug}; configure a 301 redirect if replacing an existing live link.
              </div>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Custom Domain</label>
              <input aria-label="Custom Domain"
                type="text"
                placeholder="e.g. temple.kapaleeshwarar.org"
                value={cfg.branding.custom_domain || ''}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, custom_domain: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Custom Domain Status</label>
              <select aria-label="Custom Domain Status"
                value={cfg.branding.custom_domain_status || 'not_configured'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, custom_domain_status: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="not_configured">Not Configured</option>
                <option value="pending_dns">Pending DNS Verification</option>
                <option value="active_ssl">Active (SSL Issued)</option>
              </select>
            </div>
          </div>

          {/* Live Preview */}
          <div className="p-4 rounded-md border border-outline-variant bg-surface-container-low flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src={cfg.branding.logo_url || '/images/asset_1.png'} alt="Preview" className="w-10 h-10 rounded-full object-cover border" />
              <div>
                <div className="font-display text-title-md">{cfg.templeName}</div>
                <div className="text-label-sm text-on-surface-variant">Live Branding Preview ({cfg.branding.theme})</div>
              </div>
            </div>
            <div className="flex gap-2">
              <span className={`px-3 py-1 rounded text-label-sm font-semibold ring-1 ring-outline/70 ring-offset-1 ring-offset-surface ${swatchTextClass(cfg.branding.primary_color)}`} style={{ backgroundColor: cfg.branding.primary_color }}>
                Primary
              </span>
              <span className={`px-3 py-1 rounded text-label-sm font-semibold ring-1 ring-outline/70 ring-offset-1 ring-offset-surface ${swatchTextClass(cfg.branding.secondary_color)}`} style={{ backgroundColor: cfg.branding.secondary_color }}>
                Secondary
              </span>
            </div>
          </div>

          <div className="flex justify-end">
            <button onClick={() => savePayload({ slug: cfg.slug, branding: cfg.branding }, 'Branding saved.')} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Branding
            </button>
          </div>
        </div>
      )}

      {/* 2. Modules & Feature Flags */}
      {sec === 'modules' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-title text-title-lg">Modules &amp; Feature Flags</h3>
              <p className="text-body-md text-on-surface-variant">
                Disabled modules are hidden from Temple Admin sidebar AND blocked with HTTP 403 in the API.
              </p>
            </div>
            <button onClick={() => resetSection('modules')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {cfg.moduleDefs.map((m) => (
              <label key={m.key} className="p-3 rounded-DEFAULT border border-outline-variant flex items-center justify-between cursor-pointer hover:bg-surface-container-low">
                <div>
                  <div className="font-medium text-body-md">{m.label}</div>
                  <div className="text-label-sm text-on-surface-variant font-mono">Plan default: Enabled</div>
                </div>
                <input
                  type="checkbox"
                  checked={cfg.enabled_modules.includes(m.key)}
                  onChange={() => toggleModule(m.key)}
                  className="w-4 h-4 accent-primary"
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end">
            <button onClick={() => savePayload({ enabled_modules: cfg.enabled_modules }, 'Modules updated.')} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Modules
            </button>
          </div>
        </div>
      )}

      {/* 3. Limits & Quotas */}
      {sec === 'limits' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-title text-title-lg">Limits &amp; Quotas ({cfg.planName} Plan)</h3>
              <p className="text-body-md text-on-surface-variant">
                Warning badge appears at 80% usage; hard stop is enforced in API when usage reaches limit.
              </p>
            </div>
            <button onClick={() => resetSection('limits')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="divide-y divide-outline-variant">
            {QUOTA_META.map((q) => {
              const used = cfg.usage[q.key] || 0;
              const effective = cfg.effectiveLimits[q.key] || 0;
              const pct = effective > 0 ? Math.round((used / effective) * 100) : 0;
              return (
                <div key={q.key} className="py-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                  <div className="md:col-span-4">
                    <div className="font-medium text-body-md">{q.label}</div>
                    <div className="text-label-sm text-on-surface-variant">{q.behavior}</div>
                  </div>
                  <div className="md:col-span-3 text-body-md font-mono">
                    {used} / {effective}{' '}
                    {pct >= 100 ? (
                      <span className="px-2 py-0.5 rounded bg-status-cancelled-bg text-status-cancelled text-label-sm">Limit Hit</span>
                    ) : pct >= 80 ? (
                      <span className="px-2 py-0.5 rounded bg-status-pending-bg text-status-pending text-label-sm">80%+ Warning</span>
                    ) : null}
                  </div>
                  <div className="md:col-span-2 text-label-sm text-on-surface-variant">
                    Plan Default: <span className="font-mono">{cfg.planDefaults[q.key]}</span>
                  </div>
                  <div className="md:col-span-3">
                    <input
                      type="number"
                      min="0"
                      placeholder={`Override (${cfg.planDefaults[q.key]})`}
                      value={cfg.limit_overrides[q.key] ?? ''}
                      onChange={(e) =>
                        setCfg({
                          ...cfg,
                          limit_overrides: { ...cfg.limit_overrides, [q.key]: e.target.value === '' ? '' : Number(e.target.value) },
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface text-ink font-mono text-body-md"
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button onClick={() => savePayload({ limit_overrides: cfg.limit_overrides }, 'Limit overrides saved.')} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Limits
            </button>
          </div>
        </div>
      )}

      {/* 4. Localization */}
      {sec === 'localization' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-lg">Localization</h3>
            <button onClick={() => resetSection('localization')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Default Language</label>
              <select aria-label="Default Language"
                value={cfg.branding.language || 'en'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, language: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="en">English (en)</option>
                <option value="ta">Tamil (ta)</option>
                <option value="hi">Hindi (hi)</option>
                <option value="te">Telugu (te)</option>
                <option value="kn">Kannada (kn)</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Currency</label>
              <select aria-label="Currency"
                value={cfg.branding.currency || 'INR'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, currency: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="SGD">SGD (S$)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Timezone</label>
              <input aria-label="Timezone"
                type="text"
                value={cfg.branding.timezone || 'Asia/Kolkata'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, timezone: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Date Format</label>
              <select aria-label="Date Format"
                value={cfg.branding.date_format || 'DD/MM/YYYY'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, date_format: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Time Format</label>
              <select aria-label="Time Format"
                value={cfg.branding.time_format || '12h'}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, time_format: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="12h">12-Hour (AM/PM)</option>
                <option value="24h">24-Hour</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Financial Year Start Month</label>
              <select aria-label="Financial Year Start Month"
                value={cfg.branding.fy_start_month || 4}
                onChange={(e) => setCfg({ ...cfg, branding: { ...cfg.branding, fy_start_month: Number(e.target.value) } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value={4}>April (India FY)</option>
                <option value={1}>January (Calendar Year)</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end">
            <button onClick={() => savePayload({ branding: cfg.branding }, 'Localization saved.')} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Localization
            </button>
          </div>
        </div>
      )}

      {/* 5. Receipt & Tax */}
      {sec === 'receipt_tax' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-lg">Receipt &amp; Tax Settings</h3>
            <button onClick={() => resetSection('receipt_tax')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Receipt Prefix</label>
              <input aria-label="Receipt Prefix"
                type="text"
                value={cfg.receipt_tax_settings.receipt_prefix || 'TMP'}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, receipt_prefix: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Next Receipt Number</label>
              <input aria-label="Next Receipt Number"
                type="number"
                value={cfg.receipt_tax_settings.next_receipt_number || 1001}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, next_receipt_number: Number(e.target.value) } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              />
            </div>
            <label className="flex items-center gap-2 text-body-md">
              <input
                type="checkbox"
                checked={Boolean(cfg.receipt_tax_settings.enable_80g)}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, enable_80g: e.target.checked } })}
                className="w-4 h-4 accent-primary"
              />
              80G Tax Exemption Enabled
            </label>
            <input
              type="text"
              placeholder="80G Registration Number"
              value={cfg.receipt_tax_settings.reg_80g_number || ''}
              onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, reg_80g_number: e.target.value } })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
            />
            <label className="flex items-center gap-2 text-body-md">
              <input
                type="checkbox"
                checked={Boolean(cfg.receipt_tax_settings.enable_gst)}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, enable_gst: e.target.checked } })}
                className="w-4 h-4 accent-primary"
              />
              GST Enabled
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="GSTIN"
                value={cfg.receipt_tax_settings.gstin || ''}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, gstin: e.target.value } })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
              <input
                type="number"
                placeholder="Default Tax %"
                value={cfg.receipt_tax_settings.default_tax_pct || 0}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, default_tax_pct: Number(e.target.value) } })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
            <label className="flex items-center gap-2 text-body-md sm:col-span-2">
              <input
                type="checkbox"
                checked={Boolean(cfg.receipt_tax_settings.enable_fcra)}
                onChange={(e) => setCfg({ ...cfg, receipt_tax_settings: { ...cfg.receipt_tax_settings, enable_fcra: e.target.checked } })}
                className="w-4 h-4 accent-primary"
              />
              FCRA Foreign Contributions Enabled
            </label>
          </div>

          <div className="pt-3 border-t border-outline-variant">
            <div className="text-label-md font-semibold mb-2">Donation Categories</div>
            <div className="flex flex-wrap gap-2 mb-2">
              {(cfg.receipt_tax_settings.donation_categories || []).map((c) => (
                <span key={c} className="px-3 py-1 rounded-full bg-surface-container text-label-md flex items-center gap-1.5">
                  {c}
                  <button
                    type="button"
                    onClick={() =>
                      setCfg({
                        ...cfg,
                        receipt_tax_settings: {
                          ...cfg.receipt_tax_settings,
                          donation_categories: cfg.receipt_tax_settings.donation_categories.filter((x) => x !== c),
                        },
                      })
                    }
                    className="text-error font-bold"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Add category..."
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                className="min-h-[44px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newCat.trim()) return;
                  setCfg({
                    ...cfg,
                    receipt_tax_settings: {
                      ...cfg.receipt_tax_settings,
                      donation_categories: [...(cfg.receipt_tax_settings.donation_categories || []), newCat.trim()],
                    },
                  });
                  setNewCat('');
                }}
                className="min-h-[44px] px-3.5 py-1.5 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
              >
                Add
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button onClick={() => savePayload({ receipt_tax_settings: cfg.receipt_tax_settings }, 'Receipt & tax settings saved.')} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Receipt &amp; Tax
            </button>
          </div>
        </div>
      )}

      {/* 6. Payment Setup */}
      {sec === 'payment' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-lg">Payment Setup</h3>
            <button onClick={() => resetSection('payment')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Payment Provider</label>
              <select aria-label="Payment Provider"
                value={cfg.payment_settings.provider || 'manual'}
                onChange={(e) => setCfg({ ...cfg, payment_settings: { ...cfg.payment_settings, provider: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="razorpay">Razorpay</option>
                <option value="stripe">Stripe</option>
                <option value="manual">Manual / Counter Only</option>
                <option value="none">None</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Mode</label>
              <select aria-label="Mode"
                value={cfg.payment_settings.mode || 'test'}
                onChange={(e) => setCfg({ ...cfg, payment_settings: { ...cfg.payment_settings, mode: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="test">Test / Sandbox</option>
                <option value="live">Live Production</option>
              </select>
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Public Key ID</label>
              <input aria-label="Public Key ID"
                type="text"
                value={cfg.payment_settings.key_id || ''}
                onChange={(e) => setCfg({ ...cfg, payment_settings: { ...cfg.payment_settings, key_id: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">
                Secret Key ({cfg.payment_settings.has_secret ? 'Configured ✓ (encrypted)' : 'Not set'})
              </label>
              <input
                type="password"
                placeholder="Enter new secret key to rotate/set (never displayed)"
                value={newSecretKey}
                onChange={(e) => setNewSecretKey(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Temple UPI ID</label>
              <input aria-label="Temple UPI ID"
                type="text"
                placeholder="e.g. temple@icici"
                value={cfg.payment_settings.upi_id || ''}
                onChange={(e) => setCfg({ ...cfg, payment_settings: { ...cfg.payment_settings, upi_id: e.target.value } })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              />
            </div>
            <label className="flex items-center gap-2 text-body-md pt-6">
              <input
                type="checkbox"
                checked={Boolean(cfg.payment_settings.display_upi)}
                onChange={(e) => setCfg({ ...cfg, payment_settings: { ...cfg.payment_settings, display_upi: e.target.checked } })}
                className="w-4 h-4 accent-primary"
              />
              Display UPI ID on Public Website &amp; Mobile
            </label>
          </div>
          <div className="flex justify-end">
            <button
              onClick={() => {
                savePayload(
                  { payment_settings: { ...cfg.payment_settings, secret_key: newSecretKey || undefined } },
                  'Payment settings saved (secret encrypted).'
                );
                setNewSecretKey('');
              }}
              className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label"
            >
              Save Payment Setup
            </button>
          </div>
        </div>
      )}

      {/* 7. Communication Settings */}
      {sec === 'communication' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-lg">Communication Settings &amp; Templates</h3>
            <button onClick={() => resetSection('communication')} className="min-h-[44px] inline-flex items-center px-2 text-label-md text-accent-text hover:underline">
              Reset to plan default
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Sender Name"
              value={cfg.communication_settings.sender_name || ''}
              onChange={(e) => setCfg({ ...cfg, communication_settings: { ...cfg.communication_settings, sender_name: e.target.value } })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
            />
            <input
              type="email"
              placeholder="Sender Email"
              value={cfg.communication_settings.sender_email || ''}
              onChange={(e) => setCfg({ ...cfg, communication_settings: { ...cfg.communication_settings, sender_email: e.target.value } })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
            />
            <input
              type="text"
              placeholder="WhatsApp Business Number"
              value={cfg.communication_settings.whatsapp_number || ''}
              onChange={(e) => setCfg({ ...cfg, communication_settings: { ...cfg.communication_settings, whatsapp_number: e.target.value } })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
            />
          </div>
          <div className="text-label-sm text-on-surface-variant font-mono">
            Available variables: {'{{devotee_name}}, {{service_name}}, {{booking_code}}, {{date}}, {{time_slot}}, {{amount}}, {{receipt_no}}'}
          </div>
          {['booking_confirm', 'receipt', 'reminder'].map((tplKey) => (
            <div key={tplKey}>
              <label className="block text-label-md text-on-surface-variant mb-1 capitalize">{tplKey.replace('_', ' ')} Template</label>
              <textarea
                rows={2}
                value={cfg.communication_settings.templates?.[tplKey] || ''}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    communication_settings: {
                      ...cfg.communication_settings,
                      templates: { ...cfg.communication_settings.templates, [tplKey]: e.target.value },
                    },
                  })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
          ))}
          <div className="flex justify-end">
            <button onClick={() => savePayload({ communication_settings: cfg.communication_settings }, 'Communication settings saved.')} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Communication Settings
            </button>
          </div>
        </div>
      )}

      {/* 8. Data Tools */}
      {sec === 'data_tools' && (
        <div className="flex flex-col gap-5">
          {/* CSV Import */}
          <div className="portal-card p-6 flex flex-col gap-3">
            <h3 className="font-title text-title-lg">Import Devotees / Services from CSV</h3>
            <div className="flex flex-wrap items-center gap-3">
              <select value={csvEntity} onChange={(e) => setCsvEntity(e.target.value)} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
                <option value="devotees">Devotees</option>
                <option value="services">Poojas &amp; Services</option>
              </select>
              <button type="button" onClick={downloadCsvTemplate} className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md">
                Download Template
              </button>
              <input type="file" accept=".csv" onChange={handleCsvFile} className="w-full text-body-md text-on-surface-variant file:mr-3 file:min-h-[44px] file:px-3 file:py-2 file:rounded-DEFAULT file:border file:border-outline file:bg-surface-container-low file:text-ink file:text-label-md file:font-semibold hover:file:bg-surface-container file:cursor-pointer" />
            </div>
            {csvRows.length > 0 && (
              <div className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-md">
                <div>Previewing <strong>{csvRows.length}</strong> rows ready to import into {csvEntity}.</div>
                <button type="button" onClick={runCsvImport} className="mt-2 min-h-[44px] px-4 py-1.5 rounded-DEFAULT bg-primary text-on-primary text-label-md">
                  Run Import
                </button>
              </div>
            )}
            {csvResult && (
              <div className="p-3 rounded bg-surface-container-low border text-body-md">
                Imported: <strong>{csvResult.importedCount}</strong> • Errors: <strong>{csvResult.errors.length}</strong>
                {csvResult.errors.map((err, i) => (
                  <div key={i} className="text-error text-label-sm">Row {err.row}: {err.message}</div>
                ))}
              </div>
            )}
          </div>

          {/* Export & Reset */}
          <div className="portal-card p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-title text-title-lg">Export &amp; Sample Data</h3>
              <p className="text-body-md text-on-surface-variant">Download all temple records as a ZIP of CSVs, or reset demo data.</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={handleExportZip} className="min-h-[44px] px-4 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-label text-label-md">
                Export Temple Data (.zip)
              </button>
              <button type="button" onClick={handleResetDemo} className="min-h-[44px] px-4 py-2 rounded-DEFAULT border border-status-pending bg-surface text-status-pending font-label text-label-md">
                Reset Demo Data
              </button>
            </div>
          </div>

          {/* Archive / Restore */}
          <div className="bg-surface-container-lowest border border-error/30 rounded-md p-6 shadow-sm flex flex-col gap-3">
            <h3 className="font-title text-title-lg text-error">
              {cfg.status === 'archived' ? 'Restore Archived Temple' : 'Archive Temple (Soft Delete)'}
            </h3>
            {cfg.status === 'archived' ? (
              <button type="button" onClick={handleRestore} className="w-fit min-h-[44px] px-4 py-2 rounded-DEFAULT bg-status-confirmed text-on-status-confirmed font-label text-label-md font-semibold">
                Restore Temple
              </button>
            ) : (
              <>
                <p className="text-body-md text-on-surface-variant">
                  Type <strong>{cfg.templeName}</strong> and provide a reason to archive this temple.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder={`Type "${cfg.templeName}"`}
                    value={archiveConfirm}
                    onChange={(e) => setArchiveConfirm(e.target.value)}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                  <input
                    type="text"
                    placeholder="Archive reason (required)"
                    value={archiveReason}
                    onChange={(e) => setArchiveReason(e.target.value)}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                </div>
                <button type="button" onClick={handleArchive} className="w-fit min-h-[44px] px-4 py-2 rounded-DEFAULT bg-error text-on-error font-label text-label-md font-semibold">
                  Archive Temple
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
