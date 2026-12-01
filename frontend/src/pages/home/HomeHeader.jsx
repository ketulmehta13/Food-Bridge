import { Link } from 'react-router-dom';
import { useAuth, homePathFor } from '@/features/auth/AuthContext.jsx';
import Button from '@/components/ui/Button.jsx';
import ThemeToggle from '@/components/shared/ThemeToggle.jsx';
import { linkButton } from './styles.js';

// Top bar of the landing page (same look as the NGO / donor bars).
// Logged out: Log in + Register. Logged in: Go to dashboard + Log out.
export default function HomeHeader() {
  const { user, loading, logout } = useAuth();

  return (
    <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:gap-3">
        <Link to="/" className="mr-auto text-lg font-bold text-brand-dark">
          FoodBridge
        </Link>
        <ThemeToggle />
        {/* Fixed-width slot while the session loads, so the bar does not jump. */}
        {loading ? (
          <span className="h-9 w-32" aria-hidden />
        ) : user ? (
          <>
            <Link to={homePathFor(user)} className={`${linkButton.primary} px-3 py-1.5`}>
              <span className="sm:hidden">Dashboard</span>
              <span className="hidden sm:inline">Go to dashboard</span>
            </Link>
            <Button variant="secondary" onClick={logout} className="px-3 py-1.5">
              Log out
            </Button>
          </>
        ) : (
          <>
            <Link to="/login" className={`${linkButton.secondary} px-3 py-1.5`}>
              Log in
            </Link>
            <Link to="/register" className={`${linkButton.primary} px-3 py-1.5`}>
              Register
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
