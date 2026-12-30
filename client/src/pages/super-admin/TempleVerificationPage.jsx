import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import AddTempleWizardModal from '../../components/AddTempleWizardModal';

export default function TempleVerificationPage() {
  const [temples, setTemples] = useState([]);
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState('');
  const [approveWizardTarget, setApproveWizardTarget] = useState(null);
  const [error, setError] = useState('');

  function load() {
    api.get('/temples').then((rows) => {
      setTemples(rows);
      const pending = rows.find((r) => r.verification_status === 'pending' || r.status === 'pending') || rows[0];
      if (pending && !selected) {
        setSelected(pending);
        setNotes(pending.verification_notes || '');
      }
    });
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAction(verification_status) {
    if (!selected) return;
    setError('');
    if ((verification_status === 'rejected' || verification_status === 'changes_requested') && !notes.trim()) {
      setError('Please enter a reason / notes before rejecting or requesting changes.');
      return;
    }
    try {
      const updated = await api.patch(`/super/temples/${selected.id}/verification`, {
        verification_status,
        verification_notes: notes,
      });
      setSelected(updated);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Temple Verification Queue</h1>
        <p className="text-body-md text-on-surface-variant">
          Audit trust deeds, HRCE/Endowment registration, and onboard approved temples via the 6-step wizard
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm divide-y divide-outline-variant">
          {temples.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setSelected(t);
                setNotes(t.verification_notes || '');
                setError('');
              }}
              className={`w-full text-left p-4 flex items-center justify-between gap-3 hover:bg-surface-container-low ${
                selected?.id === t.id ? 'bg-primary-container/40' : ''
              }`}
            >
              <div>
                <div className="font-title text-title-md">{t.name}</div>
                <div className="text-label-sm text-on-surface-variant">{t.city}, {t.state}</div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-label-sm capitalize ${
                  t.verification_status === 'verified'
                    ? 'bg-status-confirmed-bg text-status-confirmed'
                    : t.verification_status === 'rejected'
                    ? 'bg-status-cancelled-bg text-status-cancelled'
                    : 'bg-status-pending-bg text-status-pending'
                }`}
              >
                {(t.verification_status || t.status).replace('_', ' ')}
              </span>
            </button>
          ))}
        </section>

        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-6">
          {selected ? (
            <div className="flex flex-col gap-4">
              {error && (
                <div className="p-3 rounded-DEFAULT bg-error-container text-on-error-container text-body-md">
                  {error}
                </div>
              )}
              <div className="flex items-center gap-4">
                <img
                  src={selected.branding?.logo_url || '/images/asset_1.png'}
                  alt={selected.name}
                  className="w-16 h-16 rounded-md object-cover border border-outline-variant"
                />
                <div>
                  <h2 className="font-display text-headline-md text-on-surface">{selected.name}</h2>
                  <div className="text-body-md text-on-surface-variant">
                    {selected.trust_name} • Reg: <span className="font-mono">{selected.reg_number}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md">
                <div>
                  <div className="text-label-sm text-on-surface-variant">Presiding Deity</div>
                  <div className="font-medium">{selected.deity}</div>
                </div>
                <div>
                  <div className="text-label-sm text-on-surface-variant">Contact</div>
                  <div>{selected.phone} • {selected.email}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-label-sm text-on-surface-variant">Darshan Timings</div>
                  <div>{selected.timings}</div>
                </div>
              </div>

              <div>
                <label htmlFor="verification-notes" className="block text-label-md text-on-surface-variant mb-1">
                  Verification Notes / Reason (required for Reject or Request Changes)
                </label>
                <textarea
                  id="verification-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline"
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => setApproveWizardTarget(selected)}
                  className="px-4 py-2 rounded-DEFAULT bg-status-confirmed text-white font-label text-label-md"
                >
                  Approve &amp; Onboard (Wizard)
                </button>
                <button
                  onClick={() => handleAction('changes_requested')}
                  className="px-4 py-2 rounded-DEFAULT bg-status-pending text-white font-label text-label-md"
                >
                  Request Changes
                </button>
                <button
                  onClick={() => handleAction('rejected')}
                  className="px-4 py-2 rounded-DEFAULT border border-error text-error font-label text-label-md"
                >
                  Reject Application
                </button>
              </div>
            </div>
          ) : (
            <div>Select a temple to review.</div>
          )}
        </section>
      </div>

      {approveWizardTarget && (
        <AddTempleWizardModal
          initialRegistration={approveWizardTarget}
          onClose={() => setApproveWizardTarget(null)}
          onCreated={(res) => {
            setSelected(res.temple);
            load();
          }}
        />
      )}
    </div>
  );
}
