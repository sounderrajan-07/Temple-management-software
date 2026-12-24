import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider } from './context/I18nContext';
import { DensityProvider } from './context/DensityContext';
import { ToastProvider } from './context/ToastContext';
import { api } from './api';
import PortalLayout from './components/PortalLayout';

// Temple Admin Pages
import OverviewPage from './pages/temple-admin/OverviewPage';
import CounterHomePage from './pages/temple-admin/CounterHomePage';
import PriestHomePage from './pages/temple-admin/PriestHomePage';
import AccountantHomePage from './pages/temple-admin/AccountantHomePage';
import DevoteesPage from './pages/temple-admin/DevoteesPage';
import ServicesPage from './pages/temple-admin/ServicesPage';
import CounterBookingPage from './pages/temple-admin/CounterBookingPage';
import BookingCalendarPage from './pages/temple-admin/BookingCalendarPage';
import FinancePage from './pages/temple-admin/FinancePage';
import DonationsPage from './pages/temple-admin/DonationsPage';
import FestivalsPage from './pages/temple-admin/FestivalsPage';
import PriestsStaffPage from './pages/temple-admin/PriestsStaffPage';
import AnnadhanamPage from './pages/temple-admin/AnnadhanamPage';
import InventoryPage from './pages/temple-admin/InventoryPage';
import WebsiteManagePage from './pages/temple-admin/WebsiteManagePage';
import ReportsCentrePage from './pages/temple-admin/ReportsCentrePage';
import CommunicationsPage from './pages/temple-admin/CommunicationsPage';
import RolesPage from './pages/temple-admin/RolesPage';
import TempleSupportPage from './pages/temple-admin/TempleSupportPage';
import SettingsPage from './pages/temple-admin/SettingsPage';

// Super Admin Pages
import SuperAdminOverviewPage from './pages/super-admin/SuperAdminOverviewPage';
import AllTemplesPage from './pages/super-admin/AllTemplesPage';
import Temple360Page from './pages/super-admin/Temple360Page';
import TempleVerificationPage from './pages/super-admin/TempleVerificationPage';
import SubscriptionPlansPage from './pages/super-admin/SubscriptionPlansPage';
import SubscriptionsPage from './pages/super-admin/SubscriptionsPage';
import RevenuePage from './pages/super-admin/RevenuePage';
import PlatformUsersPage from './pages/super-admin/PlatformUsersPage';
import PlatformSettingsPage from './pages/super-admin/PlatformSettingsPage';
import SupportTicketsPage from './pages/super-admin/SupportTicketsPage';
import AuditLogsPage from './pages/super-admin/AuditLogsPage';

// Public & Mobile Pages
import PublicWebsitePage from './pages/public/PublicWebsitePage';
import DevoteeMobilePage from './pages/public/DevoteeMobilePage';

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
    <Routes>
      <Route path="/" element={<RoleHomeRedirect />} />
      <Route path="/website" element={<PublicWebsitePage />} />
      <Route path="/website/:slug" element={<PublicWebsitePage />} />
      <Route path="/mobile" element={<DevoteeMobilePage />} />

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

      <Route path="*" element={<RoleHomeRedirect />} />
    </Routes>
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
