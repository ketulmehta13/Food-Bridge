// Shared class names for links that look like buttons (same look as components/ui/Button).
const base =
  'inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2';

export const linkButton = {
  primary: `${base} bg-brand text-white hover:bg-brand-dark`,
  secondary: `${base} bg-white text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50`,
};

/** Width + padding of every landing page section. */
export const container = 'mx-auto max-w-6xl px-4';
