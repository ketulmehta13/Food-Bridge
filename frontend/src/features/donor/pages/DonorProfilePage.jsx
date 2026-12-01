import { useState } from 'react';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import LocationPicker from '@/components/shared/LocationPicker.jsx';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONOR_CATEGORIES } from '@/constants/index.js';
import { formatDateTime, label, toOptions } from '@/utils/format.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { getMyProfile, updateMyProfile } from '../api/donor.api.js';
import Skeleton from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';
import { buildProfileChanges, userToForm, validateProfileForm } from '../utils/profileForm.js';

// My profile (/donor/profile): view mode + edit form (PATCH /api/users/me, Ketul's task 10).
// Email, account type and verification can't be changed here and are shown read-only.

const CATEGORY_OPTIONS = toOptions(DONOR_CATEGORIES);

/** Which form inputs each error belongs to (error keys use the server's field paths). */
const FIELD_INPUTS = {
  name: ['name'],
  phone: ['phone'],
  'donorProfile.businessName': ['businessName'],
  'donorProfile.donorCategory': ['donorCategory'],
  'address.line1': ['line1'],
  'address.city': ['city'],
  'address.state': ['state'],
  'address.pincode': ['pincode'],
  location: ['lat', 'lng'],
};

const Row = ({ term, children }) => (
  <div className="grid gap-1 border-t border-gray-100 py-2 first:border-t-0 sm:grid-cols-3 sm:gap-2">
    <dt className="text-sm text-gray-500">{term}</dt>
    <dd className="break-words text-sm text-gray-900 sm:col-span-2">{children || '—'}</dd>
  </div>
);

const addressOf = (user) =>
  [user.address?.line1, user.address?.city, user.address?.state, user.address?.pincode].filter(Boolean).join(', ');

const locationOf = (user) =>
  user.location?.coordinates ? `${user.location.coordinates[1]}, ${user.location.coordinates[0]}` : '';

/** A friendly message for a failed save (rate limit and expired session get their own wording). */
const saveErrorMessage = (err) => {
  const status = err.response?.status;
  if (status === 429) return 'You have changed your profile many times in a short while. Please wait a few minutes and try again.';
  if (status === 401) return 'Your session has expired. Please log in again.';
  return getErrorMessage(err);
};

export default function DonorProfilePage() {
  const { updateUser } = useAuth();
  const toast = useToast();
  const { data: user, setData: setUser, error: loadError, loading } = useAsync(getMyProfile, []);

  const [form, setForm] = useState(null); // null = view mode
  const [initial, setInitial] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [saveError, setSaveError] = useState(null); // { message, tone }
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    const values = userToForm(user);
    setForm(values);
    setInitial(values);
    setSubmitted(false);
    setServerErrors({});
    setSaveError(null);
  };

  const stopEditing = () => {
    setForm(null);
    setSaveError(null);
  };

  const set = (key) => (e) => {
    setServerErrors({});
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const changes = form ? buildProfileChanges(form, initial) : {};
  const hasChanges = Object.keys(changes).length > 0;
  // A client error shows as soon as its own field is touched (or after pressing Save).
  const clientErrors = form
    ? Object.fromEntries(
        Object.entries(validateProfileForm(form, initial)).filter(
          ([field]) => submitted || (FIELD_INPUTS[field] ?? []).some((key) => form[key] !== initial[key])
        )
      )
    : {};
  const errors = { ...serverErrors, ...clientErrors };

  const save = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setSaveError(null);
    setServerErrors({});
    if (Object.keys(validateProfileForm(form, initial)).length) return;
    if (!hasChanges) return;
    setSaving(true);
    try {
      const updated = await updateMyProfile(changes);
      setUser(updated);
      updateUser(updated); // header + Post food defaults use the new details at once
      setForm(null);
      toast({ title: 'Profile saved', tone: 'success' });
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setSaveError({ message: saveErrorMessage(err), tone: err.response?.status === 429 ? 'warning' : 'error' });
    } finally {
      setSaving(false);
    }
  };

  const locationError = errors.location || errors['location.lat'] || errors['location.lng'];

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">My profile</h1>
        {user && !form && <Button onClick={startEditing}>Edit profile</Button>}
      </div>
      {loadError && <Alert tone="error">{loadError}</Alert>}
      {loading && !user && <Skeleton className="h-64" />}

      {user && !form && (
        <>
          <Card title="Account">
            <dl>
              <Row term="Name">{user.name}</Row>
              <Row term="Email">{user.email}</Row>
              <Row term="Phone">{user.phone}</Row>
              <Row term="Account type">{label(user.userType)}</Row>
              <Row term="Verification">{label(user.verificationStatus)}</Row>
              <Row term="Member since">{formatDateTime(user.createdAt)}</Row>
            </dl>
          </Card>
          <Card title="Business" subtitle="Used to pre-fill the pickup address when you post food.">
            <dl>
              <Row term="Business name">{user.donorProfile?.businessName}</Row>
              <Row term="Category">{label(user.donorProfile?.donorCategory)}</Row>
              <Row term="Address">{addressOf(user)}</Row>
              <Row term="Location (lat, lng)">{locationOf(user)}</Row>
            </dl>
          </Card>
        </>
      )}

      {user && form && (
        <form onSubmit={save} noValidate className="space-y-4">
          {saveError && <Alert tone={saveError.tone}>{saveError.message}</Alert>}

          <Card title="Account" subtitle="Email, account type and verification can't be changed here.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Name" maxLength={100} autoComplete="name" value={form.name} onChange={set('name')} error={errors.name} required />
              <Input
                label="Phone"
                type="tel"
                inputMode="tel"
                maxLength={16}
                autoComplete="tel"
                hint="Optional. Leave empty to remove it."
                value={form.phone}
                onChange={set('phone')}
                error={errors.phone}
              />
            </div>
            <dl className="mt-4">
              <Row term="Email">{user.email}</Row>
              <Row term="Account type">{label(user.userType)}</Row>
              <Row term="Verification">{label(user.verificationStatus)}</Row>
            </dl>
          </Card>

          <Card title="Business">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Business name"
                maxLength={150}
                autoComplete="organization"
                hint="Optional. Shown on the public leaderboard (households stay anonymous)."
                value={form.businessName}
                onChange={set('businessName')}
                error={errors['donorProfile.businessName']}
              />
              <Select
                label="Category"
                options={CATEGORY_OPTIONS}
                value={form.donorCategory}
                onChange={set('donorCategory')}
                error={errors['donorProfile.donorCategory']}
                required
              />
            </div>
          </Card>

          <Card title="Pickup address" subtitle="Optional. Pre-fills the Post food form. Empty a field to remove it.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Input
                className="col-span-2 sm:col-span-4"
                label="Street address"
                maxLength={200}
                autoComplete="street-address"
                value={form.line1}
                onChange={set('line1')}
                error={errors['address.line1']}
              />
              <Input label="City" maxLength={100} autoComplete="address-level2" value={form.city} onChange={set('city')} error={errors['address.city']} />
              <Input label="State" maxLength={100} autoComplete="address-level1" value={form.state} onChange={set('state')} error={errors['address.state']} />
              <Input
                label="Pincode"
                inputMode="numeric"
                maxLength={6}
                autoComplete="postal-code"
                value={form.pincode}
                onChange={set('pincode')}
                error={errors['address.pincode']}
              />
            </div>
            <div className="mt-4">
              <LocationPicker
                label="Pickup location"
                hint="Optional. Once saved it can be changed but not removed."
                value={{ lat: form.lat, lng: form.lng }}
                onChange={({ lat, lng }) => {
                  setServerErrors({});
                  setForm((f) => ({ ...f, lat, lng }));
                }}
                error={locationError}
              />
            </div>
          </Card>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={stopEditing} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!hasChanges} className="sm:min-w-40">
              {hasChanges ? 'Save changes' : 'Nothing to update'}
            </Button>
          </div>
        </form>
      )}
    </main>
  );
}
