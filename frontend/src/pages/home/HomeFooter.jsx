import { Link } from 'react-router-dom';
import { container } from './styles.js';

// Page footer: mission line and account links. No invented contact details.
export default function HomeFooter() {
  return (
    <footer className="border-t border-gray-200 bg-white py-8">
      <div className={`${container} flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between`}>
        <div>
          <p className="text-lg font-bold text-brand-dark">FoodBridge</p>
          <p className="mt-1 text-sm text-gray-600">Connecting surplus food with the people who need it.</p>
        </div>
        <nav aria-label="Account" className="flex gap-4 text-sm font-medium">
          <Link to="/login" className="text-gray-700 underline-offset-4 hover:underline">
            Log in
          </Link>
          <Link to="/register" className="text-gray-700 underline-offset-4 hover:underline">
            Register
          </Link>
        </nav>
      </div>
      <p className={`${container} mt-6 text-xs text-gray-500`}>© {new Date().getFullYear()} FoodBridge</p>
    </footer>
  );
}
