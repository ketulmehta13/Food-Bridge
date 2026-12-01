import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS } from '@/constants/index.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { getMyDonation, updateDonation } from '../api/donor.api.js';
import DonationForm from '../components/DonationForm.jsx';
import { SkeletonCards } from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';
import { buildBody, changedFields, donationToForm, validateDonationForm } from '../utils/donationForm.js';

// Edit a donation (/donor/donations/:id/edit). Same form as "Post food"; sends only changed fields.
// Editing is allowed only while AVAILABLE; a claim in the meantime returns 409.

const backLinkClass =
  'inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-semibold text-gray-700 ring-1 ring-inset ring-gray-300 hover:bg-gray-50';

export default function EditDonationPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const loaded = useAsync(() => getMyDonation(id), [id]);

  const [form, setForm] = useState(null);
  const [initialBody, setInitialBody] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  const donation = loaded.data?.donation;

  // Fill the form once the donation has loaded.
  useEffect(() => {
    if (!donation) return;
    const values = donationToForm(donation);
    setForm(values);
    setInitialBody(buildBody(values, { forEdit: true }));
  }, [donation]);

  const clientErrors = submitted && form ? validateDonationForm(form, { forEdit: true }) : {};
  const errors = { ...serverErrors, ...clientErrors };

  const updateForm = (next) => {
    setServerErrors({});
    setForm(next);
  };

  const submit = async () => {
    setSubmitted(true);
    setError('');
    setServerErrors({});
    if (Object.keys(validateDonationForm(form, { forEdit: true })).length) {
      setError('Please fix the highlighted fields.');
      return;
    }
    const changes = changedFields(initialBody, buildBody(form, { forEdit: true }));
    if (Object.keys(changes).length === 0) {
      setError('Nothing has changed yet.');
      return;
    }
    setSaving(true);
    try {
      await updateDonation(id, changes);
      toast({ title: 'Changes saved', tone: 'success' });
      navigate(`/donor/donations/${id}`);
    } catch (err) {
      if (err.response?.status === 409) setConflict(true);
      setServerErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
      setSaving(false);
    }
  };

  if (loaded.loading && !donation) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <SkeletonCards count={3} className="h-48" />
      </main>
    );
  }

  if (loaded.error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState title="Could not open this donation" action={<Link to="/donor/donations" className={backLinkClass}>Back to my donations</Link>}>
          {loaded.error}
        </EmptyState>
      </main>
    );
  }

  const notEditable = donation && donation.status !== DONATION_STATUS.AVAILABLE;

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <Link to={`/donor/donations/${id}`} className="text-sm font-medium text-brand-dark underline">
        ← Back to the donation
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Edit donation</h1>
        {donation && <StatusBadge status={donation.status} />}
      </div>

      {(conflict || notEditable) && (
        <Alert tone="warning" className="mt-4">
          This donation can no longer be edited: an NGO may have claimed it while you were editing, or it is no longer available.{' '}
          <Link to={`/donor/donations/${id}`} className="font-semibold underline">
            See its current status
          </Link>
          .
        </Alert>
      )}
      {error && !conflict && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}

      {form && !notEditable && !conflict && (
        <div className="mt-4">
          <DonationForm
            form={form}
            setForm={updateForm}
            errors={errors}
            showSafety={false}
            onSubmit={submit}
            submitLabel="Save changes"
            saving={saving}
            secondaryAction={
              <Link to={`/donor/donations/${id}`} className={backLinkClass}>
                Discard changes
              </Link>
            }
          />
        </div>
      )}
    </main>
  );
}
