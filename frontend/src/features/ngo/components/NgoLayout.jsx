import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import Button from '@/components/ui/Button.jsx';
import NotificationBell from '@/components/shared/NotificationBell.jsx';
import ThemeToggle from '@/components/shared/ThemeToggle.jsx';
import { SocketProvider, useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { SOCKET_EVENTS } from '@/constants/index.js';

// Navigation for NGO pages. Add a link here when a new NGO page is added.
const NAV_LINKS = [
  { to: '/ngo', label: 'Dashboard', end: true },
  { to: '/ngo/donations', label: 'Find food' },
  { to: '/ngo/claims', label: 'My claims' },
  { to: '/ngo/profile', label: 'Profile' },
];

// Shared frame for every /ngo page: top bar with navigation, bell and logout, page below.
// One live connection (SocketProvider) is shared by all NGO pages.
// Phones: logo + bell + logout on the first row, the links on a second row that scrolls sideways.
export default function NgoLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <SocketProvider>
      <VerificationListener />
      <div className="min-h-screen">
        <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <Link to="/ngo" className="text-lg font-bold text-brand-dark">
              FoodBridge
            </Link>

            <nav
              aria-label="NGO"
              className="order-last -mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 md:order-none md:mx-0 md:w-auto md:flex-1 md:px-0"
            >
              <div className="flex w-max gap-1">
                {NAV_LINKS.map((link) => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    end={link.end}
                    className={({ isActive }) =>
                      `whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
                        isActive ? 'bg-brand-light text-brand-dark' : 'text-gray-600 hover:bg-gray-100'
                      }`
                    }
                  >
                    {link.label}
                  </NavLink>
                ))}
              </div>
            </nav>

            <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
              <span className="hidden max-w-48 truncate text-sm text-gray-600 lg:inline">
                {user.ngoProfile?.orgName}
              </span>
              <ThemeToggle />
              <NotificationBell to="/ngo/notifications" />
              <Button variant="secondary" onClick={onLogout} className="px-3 py-1.5">
                Log out
              </Button>
            </div>
          </div>
        </header>
        <Outlet />
      </div>
    </SocketProvider>
  );
}

// When an admin approves or rejects this NGO, reload the user so the banner and claim buttons update live.
function VerificationListener() {
  const { reloadUser } = useAuth();
  useSocketEvent(SOCKET_EVENTS.VERIFICATION_UPDATED, reloadUser);
  return null;
}
