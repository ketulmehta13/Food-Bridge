import { Routes, Route } from 'react-router-dom';
import NgoLayout from '@/features/ngo/components/NgoLayout.jsx';
import NgoDashboard from '@/features/ngo/pages/NgoDashboard.jsx';
import NgoProfile from '@/features/ngo/pages/NgoProfile.jsx';
import BrowseDonations from '@/features/ngo/pages/BrowseDonations.jsx';
import NgoDonationDetail from '@/features/ngo/pages/NgoDonationDetail.jsx';
import MyClaims from '@/features/ngo/pages/MyClaims.jsx';
import NgoNotifications from '@/features/ngo/pages/NgoNotifications.jsx';
import ProtectedRoute from '@/components/shared/ProtectedRoute.jsx';
import { USER_TYPES } from '@/constants/index.js';

// All NGO pages live under /ngo/*. Owner: Ketul.
// Add NGO pages here only; App.jsx does not need to change.
export default function NgoRoutes() {
  return (
    // Only logged-in NGO accounts can open any /ngo page.
    <ProtectedRoute userTypes={[USER_TYPES.NGO]}>
      <Routes>
        {/* NgoLayout draws the top bar; the matching page renders inside it. */}
        <Route element={<NgoLayout />}>
          <Route index element={<NgoDashboard />} />
          <Route path="donations" element={<BrowseDonations />} />
          <Route path="donations/:id" element={<NgoDonationDetail />} />
          <Route path="claims" element={<MyClaims />} />
          <Route path="notifications" element={<NgoNotifications />} />
          <Route path="profile" element={<NgoProfile />} />
        </Route>
      </Routes>
    </ProtectedRoute>
  );
}
