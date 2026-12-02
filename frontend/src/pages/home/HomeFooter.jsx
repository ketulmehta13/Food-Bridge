import { Link } from 'react-router-dom';
import { useAuth, homePathFor } from '@/features/auth/AuthContext.jsx';
import { container } from './styles.js';

const linkClass = 'text-gray-700 underline-offset-4 hover:underline';

// Page footer: mission line and account links. No invented contact details.
// Visitors get Log in / Register; logged-in users get a link to their dashboard.
export default function HomeFooter() {
  const { user, loading } = useAuth();

  return (
    <footer className="border-t border-gray-200 bg-white py-8">
      <div className={`${container} flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between`}>
        <div>
          <p className="text-lg font-bold text-brand-dark">FoodBridge</p>
          <p className="mt-1 text-sm text-gray-600">Connecting surplus food with the people who need it.</p>
        </div>
        {!loading && (
          <nav aria-label="Account" className="flex gap-4 text-sm font-medium">
            {user ? (
              <Link to={homePathFor(user)} className={linkClass}>
                Go to dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className={linkClass}>
                  Log in
                </Link>
                <Link to="/register" className={linkClass}>
                  Register
                </Link>
              </>
            )}
          </nav>
        )}
      </div>
      <p className={`${container} mt-6 text-xs text-gray-500`}>© {new Date().getFullYear()} FoodBridge</p>
    </footer>
  );
}
