import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { createDonation } from '../api/donor.api.js';
import DonationForm from '../components/DonationForm.jsx';
import { useToast } from '../components/Toast.jsx';
import { buildBody, defaultForm, validateDonationForm } from '../utils/donationForm.js';

// Post surplus food (/donor/donations/new). After success: the detail page, with an "Add photos" prompt.
export default function CreateDonationPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [form, setForm] = useState(() => defaultForm(user));
  const [submitted, setSubmitted] = useState(false); // show live client checks after the first try
  const [serverErrors, setServerErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const clientErrors = submitted ? validateDonationForm(form) : {};
  const errors = { ...serverErrors, ...clientErrors };

  const updateForm = (next) => {
    setServerErrors({});
    setForm(next);
  };

  const submit = async () => {
    setSubmitted(true);
    setError('');
    setServerErrors({});
    const found = validateDonationForm(form);
    if (Object.keys(found).length) {
      setError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      const donation = await createDonation(buildBody(form));
      toast({ title: 'Food posted', message: 'Nearby NGOs are being alerted.', tone: 'success' });
      navigate(`/donor/donations/${donation._id}?new=1`);
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">Post surplus food</h1>
      <p className="mt-1 text-sm text-gray-600">
        Takes about a minute. Verified NGOs nearby are alerted as soon as you post.
      </p>

      {error && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}

      <div className="mt-4">
        <DonationForm
          form={form}
          setForm={updateForm}
          errors={errors}
          onSubmit={submit}
          submitLabel="Post food"
          saving={saving}
          secondaryAction={
            <Link
              to="/donor"
              className="inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-semibold text-gray-700 ring-1 ring-inset ring-gray-300 hover:bg-gray-50"
            >
              Cancel
            </Link>
          }
        />
      </div>
    </main>
  );
}
