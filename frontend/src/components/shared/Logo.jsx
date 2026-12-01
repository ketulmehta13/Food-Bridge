import { Link } from 'react-router-dom';

// FoodBridge logo: green tile (bowl + bridge + leaf) and the "FoodBridge" wordmark.
// Clicking it always goes to the home page (/). Theme aware: the tile keeps its colours,
// "Food" follows the text colour (dark on light, light on dark) and "Bridge" uses the brand green.
//   <Logo />                    header size
//   <Logo size="lg" />          auth pages
//   <Logo suffix="Admin" />     small label after the wordmark

const SIZES = {
  md: { icon: 'h-7 w-7 sm:h-8 sm:w-8', text: 'text-lg sm:text-xl' }, // a bit smaller on phones
  lg: { icon: 'h-11 w-11', text: 'text-3xl' },
};

/** Just the square icon (also used as the browser tab icon, see public/favicon.svg). */
export function LogoMark({ className = 'h-8 w-8' }) {
  return (
    <svg viewBox="0 0 64 64" className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="#15803d" />
      {/* leaf */}
      <path d="M35.6 7.4c-4.8 1.9-6.9 6.2-4.6 11.6l.6 1.3c4.3-2.6 5.6-7.4 4-12.9z" fill="#bbf7d0" />
      {/* bridge arch with three cables */}
      <path
        d="M14.5 36.5C19 28.6 25.2 24.3 32 24.3s13 4.3 17.5 12.2"
        fill="none"
        stroke="#fff"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <path d="M23.4 29.2v6.6M32 26.4v9.4M40.6 29.2v6.6" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
      {/* bowl */}
      <path d="M10.8 38.6h42.4c-.6 9.6-9.6 15.6-21.2 15.8C20.4 54.2 11.4 48.2 10.8 38.6z" fill="#fff" />
    </svg>
  );
}

export default function Logo({ size = 'md', suffix, className = '' }) {
  const s = SIZES[size] ?? SIZES.md;
  return (
    <Link
      to="/"
      aria-label="FoodBridge home"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg sm:gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${className}`}
    >
      <LogoMark className={s.icon} />
      <span className={`font-bold leading-none tracking-tight ${s.text}`} style={{ fontFamily: 'var(--font-display)' }}>
        <span className="text-gray-900">Food</span>
        <span className="text-brand">Bridge</span>
      </span>
      {suffix && <span className="self-end text-sm font-medium text-gray-500">{suffix}</span>}
    </Link>
  );
}
