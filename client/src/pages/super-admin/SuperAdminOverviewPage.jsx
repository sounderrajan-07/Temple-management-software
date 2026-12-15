import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';

export default function SuperAdminOverviewPage() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/super-admin/overview').then(setData);
  }, []);

  if (!data) return <div className="p-8 text-on-surface-variant">Loading Global Trust Network...</div>;
  const { kpis, pendingTemples } = data;

  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-md bg-surface-container-lowest border border-outline-variant px-6 py-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="text-label-sm font-label text-primary-text uppercase tracking-wider">Global Trust Network</div>
          <h1 className="font-display text-headline-lg text-on-surface mt-0.5">Namaste, Arvind — Platform Overview</h1>
          <p className="text-body-md text-on-surface-variant">
            Multi-temple governance, HRCE/Endowment verification queue, and SaaS subscription billing
          </p>
        </div>
        <Link
          to="/super/verification"
          className="px-4 py-2 rounded-DEFAULT bg-secondary text-on-secondary font-label text-label-md"
        >
          Review {kpis.pendingVerification} Pending Temples
        </Link>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {[
          { label: 'Registered Temples', val: kpis.totalTemples },
          { label: 'Verified Temples', val: kpis.verifiedTemples },
          { label: 'Pending KYC', val: kpis.pendingVerification },
          { label: 'Platform Bookings', val: kpis.totalBookings },
          { label: 'Booking Volume', val: formatINR(kpis.bookingVolume) },
          { label: '80G Donations', val: formatINR(kpis.donationVolume) },
        ].map((k) => (
          <div key={k.label} className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
            <div className="text-label-md text-on-surface-variant">{k.label}</div>
            <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">{k.val}</div>
          </div>
        ))}
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
          <h2 className="font-title text-title-lg">Pending Temple Verifications</h2>
          <Link to="/super/verification" className="text-label-md text-primary-text hover:underline">
            Open Queue
          </Link>
        </div>
        <div className="divide-y divide-outline-variant">
          {pendingTemples.map((t) => (
            <div key={t.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="font-title text-title-md">{t.name}</div>
                <div className="text-body-md text-on-surface-variant">
                  {t.city}, {t.state} • Reg: {t.reg_number} • Plan: {t.plan_name}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-status-pending-bg text-status-pending text-label-sm">
                Pending Review
              </span>
            </div>
          ))}
          {pendingTemples.length === 0 && (
            <div className="p-6 text-on-surface-variant">All temples verified!</div>
          )}
        </div>
      </section>
    </div>
  );
}
