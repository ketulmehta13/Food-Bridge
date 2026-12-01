import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import api from '@/api/axiosInstance.js';
import { useAuth, homePathFor } from '@/features/auth/AuthContext.jsx';
import AuthCard from '@/features/auth/components/AuthCard.jsx';
import Input from '@/components/ui/Input.jsx';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { USER_TYPES, VERIFICATION_STATUS } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';

// /verify-email (task 15). Owner: Ketul.
//  - with ?token=...  : confirms the email (the link from the verification email)
//  - without a token  : "check your email" after signup, with "send a new link"

const linkClass = 'text-sm font-medium text-brand-dark hover:underline';

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const location = useLocation();
  const { user, reloadUser } = useAuth();

  const [state, setState] = useState(token ? 'verifying' : 'waiting'); // verifying | done | failed | waiting
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const started = useRef(false); // the link works once: never send it twice (React dev double effects)

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api
      .post('/auth/verify-email', { token })
      .then(async (res) => {
        setResult(res.data.data);
        setState('done');
        await reloadUser(); // if logged in, pick up the new status straight away
      })
      .catch((err) => {
        setError(getErrorMessage(err));
        setState('failed');
      });
  }, [token, reloadUser]);

  const email = location.state?.email || user?.email || '';
  const home = user ? homePathFor(user) : '/login';

  if (state === 'verifying') {
    return (
      <AuthCard title="Confirming your email" subtitle="One moment…">
        <p className="text-sm text-gray-600">Checking your link.</p>
      </AuthCard>
    );
  }

  if (state === 'done') {
    const ngoWaiting =
      result?.userType === USER_TYPES.NGO && result?.verificationStatus !== VERIFICATION_STATUS.VERIFIED;
    return (
      <AuthCard title="Email confirmed" subtitle="Thank you for confirming your email address.">
        <Alert tone="success">
          {ngoWaiting
            ? 'Your email is confirmed. An admin still needs to approve your NGO before you can claim food.'
            : 'Your account is ready. You can now use FoodBridge.'}
        </Alert>
        <div className="mt-4">
          <Link to={home} className={linkClass}>
            {user ? 'Continue' : 'Log in'}
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={state === 'failed' ? 'This link did not work' : 'Check your email'}
      subtitle={
        state === 'failed'
          ? 'Links work once and expire after 24 hours. Ask for a new one below.'
          : 'We sent you a link to confirm your email address.'
      }
    >
      {state === 'failed' ? (
        <Alert tone="error">{error}</Alert>
      ) : (
        <p className="text-sm text-gray-600">
          Open the email{email ? ` we sent to ${email}` : ''} and click the link. Until then you can look
          around, but you can&apos;t post food yet.
        </p>
      )}
      <ResendForm initialEmail={email} />
      <div className="mt-6 flex flex-wrap gap-4">
        <Link to={home} className={linkClass}>
          {user ? 'Continue to FoodBridge' : 'Back to log in'}
        </Link>
      </div>
    </AuthCard>
  );
}

/** "Send me a new link". The server gives the same answer for every email (no account lookup). */
function ResendForm({ initialEmail }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState({ tone: '', text: '' });

  // The logged-in user loads after the first render: fill the box then, unless already typed in.
  useEffect(() => {
    if (initialEmail) setEmail((current) => current || initialEmail);
  }, [initialEmail]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotice({ tone: '', text: '' });
    try {
      const res = await api.post('/auth/resend-verification', { email: email.trim() });
      setNotice({ tone: 'success', text: res.data.message });
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-3">
      <Input
        label="Email"
        type="email"
        name="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
      />
      <Alert tone={notice.tone || 'info'}>{notice.text}</Alert>
      <Button type="submit" variant="secondary" loading={busy} className="w-full">
        Send a new link
      </Button>
    </form>
  );
}
