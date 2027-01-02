import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider } from './context/I18nContext';
import { DensityProvider } from './context/DensityContext';
import { ToastProvider } from './context/ToastContext';
import { api } from './api';
import PortalLayout from './components/PortalLayout';
import { SkeletonCard } from './components/ui';

// Temple Admin Pages (route-level code splitting)
const OverviewPage = lazy(() => import('./pages/temple-admin/OverviewPage'));
const CounterHomePage = lazy(() => import('./pages/temple-admin/CounterHomePage'));
const PriestHomePage = lazy(() => import('./pages/temple-admin/PriestHomePage'));
const AccountantHomePage = lazy(() => import('./pages/temple-admin/AccountantHomePage'));
const DevoteesPage = lazy(() => import('./pages/temple-admin/DevoteesPage'));
const ServicesPage = lazy(() => import('./pages/temple-admin/ServicesPage'));
const CounterBookingPage = lazy(() => import('./pages/temple-admin/CounterBookingPage'));
const BookingCalendarPage = lazy(() => import('./pages/temple-admin/BookingCalendarPage'));
const FinancePage = lazy(() => import('./pages/temple-admin/FinancePage'));
const DonationsPage = lazy(() => import('./pages/temple-admin/DonationsPage'));
const FestivalsPage = lazy(() => import('./pages/temple-admin/FestivalsPage'));
const PriestsStaffPage = lazy(() => import('./pages/temple-admin/PriestsStaffPage'));
const AnnadhanamPage = lazy(() => import('./pages/temple-admin/AnnadhanamPage'));
const InventoryPage = lazy(() => import('./pages/temple-admin/InventoryPage'));
const WebsiteManagePage = lazy(() => import('./pages/temple-admin/WebsiteManagePage'));
const ReportsCentrePage = lazy(() => import('./pages/temple-admin/ReportsCentrePage'));
const CommunicationsPage = lazy(() => import('./pages/temple-admin/CommunicationsPage'));
const RolesPage = lazy(() => import('./pages/temple-admin/RolesPage'));
const TempleSupportPage = lazy(() => import('./pages/temple-admin/TempleSupportPage'));
const SettingsPage = lazy(() => import('./pages/temple-admin/SettingsPage'));

// Super Admin Pages
const SuperAdminOverviewPage = lazy(() => import('./pages/super-admin/SuperAdminOverviewPage'));
const AllTemplesPage = lazy(() => import('./pages/super-admin/AllTemplesPage'));
const Temple360Page = lazy(() => import('./pages/super-admin/Temple360Page'));
const TempleVerificationPage = lazy(() => import('./pages/super-admin/TempleVerificationPage'));
const SubscriptionPlansPage = lazy(() => import('./pages/super-admin/SubscriptionPlansPage'));
const SubscriptionsPage = lazy(() => import('./pages/super-admin/SubscriptionsPage'));
const RevenuePage = lazy(() => import('./pages/super-admin/RevenuePage'));
const PlatformUsersPage = lazy(() => import('./pages/super-admin/PlatformUsersPage'));
const PlatformSettingsPage = lazy(() => import('./pages/super-admin/PlatformSettingsPage'));
const SupportTicketsPage = lazy(() => import('./pages/super-admin/SupportTicketsPage'));
const AuditLogsPage = lazy(() => import('./pages/super-admin/AuditLogsPage'));

// Public & Mobile Pages
const KovilHomePage = lazy(() => import('./pages/public/KovilHomePage'));
const KovilSevasPage = lazy(() => import('./pages/public/KovilSevasPage'));
const KovilBookingFlowPage = lazy(() => import('./pages/public/KovilBookingFlowPage'));
const KovilTicketPage = lazy(() => import('./pages/public/KovilTicketPage'));
const KovilMyBookingsPage = lazy(() => import('./pages/public/KovilMyBookingsPage'));
const KovilDonatePage = lazy(() => import('./pages/public/KovilDonatePage'));
const KovilProfilePage = lazy(() => import('./pages/public/KovilProfilePage'));
const PublicWebsitePage = lazy(() => import('./pages/public/PublicWebsitePage'));
const DevoteeMobilePage = lazy(() => import('./pages/public/DevoteeMobilePage'));
const NotFoundPage = lazy(() => import('./pages/public/NotFoundPage'));
const KovilPreviewPage = import.meta.env.DEV
  ? lazy(() => import('./pages/public/KovilPreviewPage'))
  : null;

function RouteLoadingFallback() {
  return (
    <div className="w-full p-4 sm:p-6 flex flex-col gap-4" aria-busy="true" aria-label="Loading page">
      <div className="h-8 w-64 rounded skeleton-shimmer" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
      </div>
    </div>
  );
}

function RoleHomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/website" replace />;
  if (user.role === 'devotee') return <Navigate to="/mobile" replace />;
  if (user.role === 'counter_staff') return <Navigate to="/admin/counter-home" replace />;
  if (user.role === 'priest') return <Navigate to="/admin/priest-home" replace />;
  if (user.role === 'accountant') return <Navigate to="/admin/accountant-home" replace />;
  if (['super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor'].includes(user.role)) {
    return <Navigate to="/super/overview" replace />;
  }
  return <Navigate to="/admin/overview" replace />;
}

function AppRoutes() {
  const [darshan, setDarshan] = useState(null);

  useEffect(() => {
    const fetchTruth = () => {
      api.get('/live-truth').then((res) => {
        if (res?.darshan) setDarshan(res.darshan);
      }).catch(() => {});
    };
    fetchTruth();
    const timer = setInterval(fetchTruth, 30000);
    return () => clearInterval(timer);
  }, []);

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
      <Route path="/" element={<RoleHomeRedirect />} />
      <Route path="/website" element={<KovilHomePage />} />
      <Route path="/website/:slug" element={<KovilHomePage />} />
      <Route path="/t/:slug" element={<KovilHomePage />} />
      <Route path="/sevas" element={<KovilSevasPage />} />
      <Route path="/poojas" element={<KovilSevasPage />} />
      <Route path="/book/:serviceId" element={<KovilBookingFlowPage />} />
      <Route path="/booking/:bookingCode" element={<KovilTicketPage />} />
      <Route path="/bookings" element={<KovilMyBookingsPage />} />
      <Route path="/donate" element={<KovilDonatePage />} />
      <Route path="/profile" element={<KovilProfilePage />} />
      <Route path="/website-legacy" element={<PublicWebsitePage />} />
      <Route path="/website-legacy/:slug" element={<PublicWebsitePage />} />
      <Route path="/mobile" element={<DevoteeMobilePage />} />
      {import.meta.env.DEV && KovilPreviewPage && (
        <Route path="/__kovil-preview" element={<KovilPreviewPage />} />
      )}

      {/* Temple Admin Portal */}
      <Route path="/admin/overview" element={<PortalLayout darshan={darshan}><OverviewPage onDarshanUpdated={setDarshan} /></PortalLayout>} />
      <Route path="/admin/counter-home" element={<PortalLayout darshan={darshan}><CounterHomePage /></PortalLayout>} />
      <Route path="/admin/priest-home" element={<PortalLayout darshan={darshan}><PriestHomePage /></PortalLayout>} />
      <Route path="/admin/accountant-home" element={<PortalLayout darshan={darshan}><AccountantHomePage /></PortalLayout>} />
      <Route path="/admin/devotees" element={<PortalLayout darshan={darshan}><DevoteesPage /></PortalLayout>} />
      <Route path="/admin/services" element={<PortalLayout darshan={darshan}><ServicesPage /></PortalLayout>} />
      <Route path="/admin/counter" element={<PortalLayout darshan={darshan}><CounterBookingPage /></PortalLayout>} />
      <Route path="/admin/bookings" element={<PortalLayout darshan={darshan}><BookingCalendarPage /></PortalLayout>} />
      <Route path="/admin/finance" element={<PortalLayout darshan={darshan}><FinancePage /></PortalLayout>} />
      <Route path="/admin/donations" element={<PortalLayout darshan={darshan}><DonationsPage /></PortalLayout>} />
      <Route path="/admin/festivals" element={<PortalLayout darshan={darshan}><FestivalsPage /></PortalLayout>} />
      <Route path="/admin/priests-staff" element={<PortalLayout darshan={darshan}><PriestsStaffPage /></PortalLayout>} />
      <Route path="/admin/annadhanam" element={<PortalLayout darshan={darshan}><AnnadhanamPage /></PortalLayout>} />
      <Route path="/admin/inventory" element={<PortalLayout darshan={darshan}><InventoryPage /></PortalLayout>} />
      <Route path="/admin/website-manage" element={<PortalLayout darshan={darshan}><WebsiteManagePage /></PortalLayout>} />
      <Route path="/admin/reports" element={<PortalLayout darshan={darshan}><ReportsCentrePage /></PortalLayout>} />
      <Route
        path="/admin/communications"
        element={
          <PortalLayout darshan={darshan}>
            <CommunicationsPage onDarshanUpdated={setDarshan} />
          </PortalLayout>
        }
      />
      <Route path="/admin/roles" element={<PortalLayout darshan={darshan}><RolesPage /></PortalLayout>} />
      <Route path="/admin/settings" element={<PortalLayout darshan={darshan}><SettingsPage /></PortalLayout>} />
      <Route path="/admin/support" element={<PortalLayout darshan={darshan}><TempleSupportPage /></PortalLayout>} />

      {/* Super Admin Portal */}
      <Route path="/super/overview" element={<PortalLayout darshan={darshan}><SuperAdminOverviewPage /></PortalLayout>} />
      <Route path="/super/temples" element={<PortalLayout darshan={darshan}><AllTemplesPage /></PortalLayout>} />
      <Route path="/super/temples/:id" element={<PortalLayout darshan={darshan}><Temple360Page /></PortalLayout>} />
      <Route path="/super/verification" element={<PortalLayout darshan={darshan}><TempleVerificationPage /></PortalLayout>} />
      <Route path="/super/plans" element={<PortalLayout darshan={darshan}><SubscriptionPlansPage /></PortalLayout>} />
      <Route path="/super/subscriptions" element={<PortalLayout darshan={darshan}><SubscriptionsPage /></PortalLayout>} />
      <Route path="/super/revenue" element={<PortalLayout darshan={darshan}><RevenuePage /></PortalLayout>} />
      <Route path="/super/users" element={<PortalLayout darshan={darshan}><PlatformUsersPage /></PortalLayout>} />
      <Route path="/super/tickets" element={<PortalLayout darshan={darshan}><SupportTicketsPage /></PortalLayout>} />
      <Route path="/super/settings" element={<PortalLayout darshan={darshan}><PlatformSettingsPage /></PortalLayout>} />
      <Route path="/super/audit" element={<PortalLayout darshan={darshan}><AuditLogsPage /></PortalLayout>} />

      <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <DensityProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </ToastProvider>
        </DensityProvider>
      </I18nProvider>
    </AuthProvider>
  );
}
