import { Routes, Route } from 'react-router-dom';
import ProtectedRoute from '@/components/shared/ProtectedRoute.jsx';
import AdminLayout from '@/features/admin/components/AdminLayout.jsx';
import AdminDashboard from '@/features/admin/pages/AdminDashboard.jsx';
import VerificationsPage from '@/features/admin/verifications/VerificationsPage.jsx';
import UsersPage from '@/features/admin/users/UsersPage.jsx';
import ReportsPage from '@/features/admin/reports/ReportsPage.jsx';
import DonationsMonitorPage from '@/features/admin/donations/DonationsMonitorPage.jsx';
import AnalyticsPage from '@/features/admin/analytics/AnalyticsPage.jsx';
import { ROLES } from '@/constants/index.js';

// All admin pages live under /admin/*. Owner: Ketul (Step 0) - frozen after Step 0.
// Pages: verifications + users = Ketul; overview, reports, donations, analytics = Jay.
export default function AdminRoutes() {
  return (
    <ProtectedRoute roles={[ROLES.ADMIN]}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<AdminDashboard />} />
          <Route path="verifications" element={<VerificationsPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="donations" element={<DonationsMonitorPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
        </Route>
      </Routes>
    </ProtectedRoute>
  );
}
