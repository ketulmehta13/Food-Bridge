import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import useAsync from '@/hooks/useAsync.js';
import { formatDateTime, label } from '@/utils/format.js';
import { getMyProfile } from '../api/donor.api.js';
import Skeleton from '../components/Skeleton.jsx';

// My profile (/donor/profile). Read-only for now: editing arrives with PATCH /api/users/me (Ketul's task 10).

const Row = ({ term, children }) => (
  <div className="grid gap-1 border-t border-gray-100 py-2 first:border-t-0 sm:grid-cols-3 sm:gap-2">
    <dt className="text-sm text-gray-500">{term}</dt>
    <dd className="text-sm text-gray-900 sm:col-span-2">{children || '—'}</dd>
  </div>
);

export default function DonorProfilePage() {
  const { data: user, error, loading } = useAsync(getMyProfile, []);
  const address = user
    ? [user.address?.line1, user.address?.city, user.address?.state, user.address?.pincode].filter(Boolean).join(', ')
    : '';

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">My profile</h1>
      <Alert tone="info">Editing your profile arrives soon. Until then these details are read-only.</Alert>
      {error && <Alert tone="error">{error}</Alert>}

      {loading && !user && <Skeleton className="h-64" />}
      {user && (
        <>
          <Card title="Account">
            <dl>
              <Row term="Name">{user.name}</Row>
              <Row term="Email">{user.email}</Row>
              <Row term="Phone">{user.phone}</Row>
              <Row term="Member since">{formatDateTime(user.createdAt)}</Row>
            </dl>
          </Card>
          <Card title="Business">
            <dl>
              <Row term="Business name">{user.donorProfile?.businessName}</Row>
              <Row term="Category">{label(user.donorProfile?.donorCategory)}</Row>
              <Row term="Address">{address}</Row>
            </dl>
          </Card>
        </>
      )}
    </main>
  );
}
