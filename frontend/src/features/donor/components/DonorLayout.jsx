import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import Button from '@/components/ui/Button.jsx';
import NotificationBell from '@/components/shared/NotificationBell.jsx';
import ThemeToggle from '@/components/shared/ThemeToggle.jsx';
import { SocketProvider, useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { SOCKET_EVENTS } from '@/constants/index.js';
import { ToastProvider, useToast } from './Toast.jsx';

// Navigation for donor pages. Add a link here when a new donor page is added.
// "match" decides when a link is highlighted (NavLink's own rule can't tell
// "My donations" (/donor/donations/...) from "Post food" (/donor/donations/new)).
const NAV_LINKS = [
  { to: '/donor', label: 'Dashboard', match: (p) => p === '/donor' || p === '/donor/' },
  { to: '/donor/donations/new', label: 'Post food', match: (p) => p === '/donor/donations/new' },
  {
    to: '/donor/donations',
    label: 'My donations',
    match: (p) => p.startsWith('/donor/donations') && p !== '/donor/donations/new',
  },
  { to: '/donor/notifications', label: 'Notifications', match: (p) => p.startsWith('/donor/notifications') },
  { to: '/donor/reports', label: 'My reports', match: (p) => p.startsWith('/donor/reports') },
  { to: '/donor/profile', label: 'Profile', match: (p) => p.startsWith('/donor/profile') },
  ...(import.meta.env.DEV
    ? [{ to: '/donor/dev-tools', label: 'Dev', match: (p) => p.startsWith('/donor/dev-tools') }]
    : []),
];

/** Shows every new in-app notification as a toast (one per notification, no duplicates). */
function LiveToasts() {
  const toast = useToast();
  useSocketEvent(SOCKET_EVENTS.NOTIFICATION_NEW, (n) => {
    if (!n?.title) return;
    const donationId = n.data?.donationId;
    toast({ title: n.title, message: n.message, to: donationId ? `/donor/donations/${donationId}` : undefined });
  });
  return null;
}

// Shared frame for every /donor page: top bar with navigation, bell and logout, page below.
// One live connection (SocketProvider) is shared by all donor pages.
// Phones: logo + bell + logout on the first row, the links on a second row that scrolls sideways.
export default function DonorLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <SocketProvider>
      <ToastProvider>
        <LiveToasts />
        <div className="min-h-screen">
          <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 xl:gap-x-6 2xl:max-w-7xl">
              <Link to="/donor" className="text-lg font-bold text-brand-dark">
                FoodBridge
              </Link>

              <nav
                aria-label="Donor"
                className="order-last -mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 md:order-none md:mx-0 md:w-auto md:flex-1 md:px-0"
              >
                <div className="flex w-max gap-1">
                  {NAV_LINKS.map((link) => {
                    const active = link.match(pathname);
                    return (
                      <Link
                        key={link.to}
                        to={link.to}
                        aria-current={active ? 'page' : undefined}
                        className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
                          active ? 'bg-brand-light text-brand-dark' : 'text-gray-600 hover:bg-gray-100'
                        }`}
                      >
                        {link.label}
                      </Link>
                    );
                  })}
                </div>
              </nav>

              <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
                <span className="hidden max-w-48 truncate text-sm text-gray-600 2xl:inline">
                  {user.donorProfile?.businessName || user.name}
                </span>
                <ThemeToggle />
                <NotificationBell to="/donor/notifications" />
                <Button variant="secondary" onClick={onLogout} className="px-3 py-1.5">
                  Log out
                </Button>
              </div>
            </div>
          </header>
          <Outlet />
        </div>
      </ToastProvider>
    </SocketProvider>
  );
}
