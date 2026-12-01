import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import Button from '@/components/ui/Button.jsx';
import ThemeToggle from '@/components/shared/ThemeToggle.jsx';
import { SocketProvider } from '@/components/shared/SocketProvider.jsx';

// Navigation for admin pages. Owner: Ketul (Step 0). Each page is owned by its task owner.
const NAV_LINKS = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/verifications', label: 'Verifications' },
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/reports', label: 'Reports' },
  { to: '/admin/donations', label: 'Donations' },
  { to: '/admin/analytics', label: 'Analytics' },
];

// Frame for every /admin page: top bar with navigation + theme + logout, page below.
// Same responsive pattern as the NGO layout (links scroll sideways on phones).
export default function AdminLayout() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <SocketProvider>
      <div className="min-h-screen">
        <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <Link to="/admin" className="text-lg font-bold text-brand-dark">
              FoodBridge <span className="text-sm font-medium text-gray-500">Admin</span>
            </Link>
            <nav
              aria-label="Admin"
              className="order-last -mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 lg:order-none lg:mx-0 lg:w-auto lg:flex-1 lg:px-0"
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
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <ThemeToggle />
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
