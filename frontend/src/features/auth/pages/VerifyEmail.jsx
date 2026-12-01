import { Link } from 'react-router-dom';
import AuthCard from '@/features/auth/components/AuthCard.jsx';

// /verify-email - reserved in Step 0 for email verification (task 15). Owner: Ketul.
export default function VerifyEmail() {
  return (
    <AuthCard title="Verify your email" subtitle="Email verification is coming soon.">
      <Link to="/login" className="text-sm font-medium text-brand-dark hover:underline">
        Back to log in
      </Link>
    </AuthCard>
  );
}
