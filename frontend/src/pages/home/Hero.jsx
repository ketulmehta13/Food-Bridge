import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { container, linkButton } from './styles.js';

// The promise of the page (the only h1) and the two ways to join.
// Both buttons go to /register: the Register page does not yet read a pre-selected account type.
// They are only for visitors: hidden once logged in (and while the session loads, so they never flash).
export default function Hero() {
  const { user, loading } = useAuth();
  const showJoin = !loading && !user;

  return (
    <section aria-labelledby="hero-title" className="border-b border-gray-200 bg-gradient-to-b from-brand-light/60 to-transparent">
      <div className={`${container} py-14 sm:py-20`}>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-dark">Food rescue, made simple</p>
        <h1 id="hero-title" className="mt-3 max-w-3xl text-4xl font-bold leading-tight text-gray-900 sm:text-5xl">
          Surplus food reaches people, not bins.
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-gray-600">
          Restaurants, hotels, caterers, events and households post food they cannot use. Verified NGOs nearby are
          alerted at once, collect it while it is fresh and share it with people who need a meal.
        </p>
        {showJoin && (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to="/register" className={`${linkButton.primary} px-6 py-3 text-base`}>
              Donate surplus food
            </Link>
            <Link to="/register" className={`${linkButton.secondary} px-6 py-3 text-base`}>
              Join as an NGO
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
