import { Routes, Route } from 'react-router-dom';
import ProtectedRoute from '../../components/shared/ProtectedRoute.jsx';
import { USER_TYPES } from '../../constants/index.js';
import { getDevToken } from './api/donor.api.js';
import DonorDashboard from './pages/DonorDashboard.jsx';
import CreateDonationPage from './pages/CreateDonationPage.jsx';
import MyDonationsPage from './pages/MyDonationsPage.jsx';
import DonationDetailPage from './pages/DonationDetailPage.jsx';
import EditDonationPage from './pages/EditDonationPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import ImpactPublicPage from './pages/ImpactPublicPage.jsx';

// All donor pages live under /donor/*. Owner: Jay.
// Add donor pages here only; App.jsx does not need to change.
export default function DonorRoutes() {
  const routes = (
    <Routes>
      <Route index element={<DonorDashboard />} />
      <Route path="donations" element={<MyDonationsPage />} />
      <Route path="donations/new" element={<CreateDonationPage />} />
      <Route path="donations/:id" element={<DonationDetailPage />} />
      <Route path="donations/:id/edit" element={<EditDonationPage />} />
      <Route path="notifications" element={<NotificationsPage />} />
      <Route path="impact-public" element={<ImpactPublicPage />} />
    </Routes>
  );

  // Development only: a saved dev token (Dev Token panel) also opens the donor pages, so
  // API testing works without the login cookie. Production builds drop this branch; the
  // server checks every request either way.
  if (import.meta.env.DEV && getDevToken()) return routes;

  return <ProtectedRoute userTypes={[USER_TYPES.DONOR]}>{routes}</ProtectedRoute>;
}
