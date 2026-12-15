import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { api } from './api';
import PortalLayout from './components/PortalLayout';

// Temple Admin Pages
import OverviewPage from './pages/temple-admin/OverviewPage';
import DevoteesPage from './pages/temple-admin/DevoteesPage';
import ServicesPage from './pages/temple-admin/ServicesPage';
import CounterBookingPage from './pages/temple-admin/CounterBookingPage';
import BookingCalendarPage from './pages/temple-admin/BookingCalendarPage';
import FinancePage from './pages/temple-admin/FinancePage';
import FestivalsPage from './pages/temple-admin/FestivalsPage';
import CommunicationsPage from './pages/temple-admin/CommunicationsPage';
import RolesPage from './pages/temple-admin/RolesPage';

// Super Admin Pages
import SuperAdminOverviewPage from './pages/super-admin/SuperAdminOverviewPage';
import TempleVerificationPage from './pages/super-admin/TempleVerificationPage';
import SubscriptionPlansPage from './pages/super-admin/SubscriptionPlansPage';

// Public & Mobile Pages
import PublicWebsitePage from './pages/public/PublicWebsitePage';
import DevoteeMobilePage from './pages/public/DevoteeMobilePage';

function AppRoutes() {
  const [darshan, setDarshan] = useState(null);

  useEffect(() => {
    api.get('/communications/darshan').then(setDarshan).catch(() => {});
  }, []);

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/admin/overview" replace />} />
      <Route path="/website" element={<PublicWebsitePage />} />
      <Route path="/mobile" element={<DevoteeMobilePage />} />

      {/* Temple Admin Portal */}
      <Route path="/admin/overview" element={<PortalLayout darshan={darshan}><OverviewPage /></PortalLayout>} />
      <Route path="/admin/devotees" element={<PortalLayout darshan={darshan}><DevoteesPage /></PortalLayout>} />
      <Route path="/admin/services" element={<PortalLayout darshan={darshan}><ServicesPage /></PortalLayout>} />
      <Route path="/admin/counter" element={<PortalLayout darshan={darshan}><CounterBookingPage /></PortalLayout>} />
      <Route path="/admin/bookings" element={<PortalLayout darshan={darshan}><BookingCalendarPage /></PortalLayout>} />
      <Route path="/admin/finance" element={<PortalLayout darshan={darshan}><FinancePage /></PortalLayout>} />
      <Route path="/admin/festivals" element={<PortalLayout darshan={darshan}><FestivalsPage /></PortalLayout>} />
      <Route
        path="/admin/communications"
        element={
          <PortalLayout darshan={darshan}>
            <CommunicationsPage onDarshanUpdated={setDarshan} />
          </PortalLayout>
        }
      />
      <Route path="/admin/roles" element={<PortalLayout darshan={darshan}><RolesPage /></PortalLayout>} />

      {/* Super Admin Portal */}
      <Route path="/super/overview" element={<PortalLayout darshan={darshan}><SuperAdminOverviewPage /></PortalLayout>} />
      <Route path="/super/verification" element={<PortalLayout darshan={darshan}><TempleVerificationPage /></PortalLayout>} />
      <Route path="/super/plans" element={<PortalLayout darshan={darshan}><SubscriptionPlansPage /></PortalLayout>} />

      <Route path="*" element={<Navigate to="/admin/overview" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
