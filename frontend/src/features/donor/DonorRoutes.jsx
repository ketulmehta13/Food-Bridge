import { lazy, Suspense } from 'react';
import { Link, Routes, Route } from 'react-router-dom';
import ProtectedRoute from '@/components/shared/ProtectedRoute.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import { USER_TYPES } from '@/constants/index.js';
import DonorLayout from './components/DonorLayout.jsx';
import DonorDashboard from './pages/DonorDashboard.jsx';
import CreateDonationPage from './pages/CreateDonationPage.jsx';
import MyDonationsPage from './pages/MyDonationsPage.jsx';
import DonationDetailPage from './pages/DonationDetailPage.jsx';
import EditDonationPage from './pages/EditDonationPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import DonorProfilePage from './pages/DonorProfilePage.jsx';
import MyReportsPage from './pages/MyReportsPage.jsx';

// Development only: raw request / live event tools. In a production build
// import.meta.env.DEV is false, so this import and its route are removed entirely.
const DevToolsPage = import.meta.env.DEV ? lazy(() => import('./dev/DevToolsPage.jsx')) : null;

function DonorNotFound() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <EmptyState
        title="Page not found"
        action={
          <Link to="/donor" className="font-medium text-brand-dark underline">
            Back to the dashboard
          </Link>
        }
      >
        This donor page does not exist.
      </EmptyState>
    </main>
  );
}

// All donor pages live under /donor/*, inside DonorLayout. Owner: Jay.
// Add donor pages here only; App.jsx does not need to change.
export default function DonorRoutes() {
  return (
    <ProtectedRoute userTypes={[USER_TYPES.DONOR]}>
      <Routes>
        <Route element={<DonorLayout />}>
          <Route index element={<DonorDashboard />} />
          <Route path="donations" element={<MyDonationsPage />} />
          <Route path="donations/new" element={<CreateDonationPage />} />
          <Route path="donations/:id" element={<DonationDetailPage />} />
          <Route path="donations/:id/edit" element={<EditDonationPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="profile" element={<DonorProfilePage />} />
          <Route path="reports" element={<MyReportsPage />} />
          {import.meta.env.DEV && (
            <Route
              path="dev-tools"
              element={
                <Suspense fallback={<p className="p-8 text-center text-gray-500">Loading…</p>}>
                  <DevToolsPage />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<DonorNotFound />} />
        </Route>
      </Routes>
    </ProtectedRoute>
  );
}
