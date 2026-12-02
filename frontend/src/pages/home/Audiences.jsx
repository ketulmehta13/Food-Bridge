import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { TickIcon } from './icons.jsx';
import { container, linkButton } from './styles.js';

// "For donors" / "For NGOs": three benefits each, all describing features that exist.
const AUDIENCES = [
  {
    id: 'donors',
    title: 'For donors',
    intro: 'Restaurants, hotels, caterers, events and households.',
    benefits: [
      'Post surplus food in about a minute, with photos.',
      'See live when an NGO claims and collects it.',
      'Track the meals, food and CO₂ you have saved.',
    ],
    cta: 'Donate surplus food',
  },
  {
    id: 'ngos',
    title: 'For NGOs',
    intro: 'Registered organisations that feed people in need.',
    benefits: [
      'Get instant alerts for food within your service area.',
      'Claim it, collect it with a one-time code, no phone tag.',
      'Record every distribution and show your impact.',
    ],
    cta: 'Join as an NGO',
  },
];

export default function Audiences() {
  const { user, loading } = useAuth();
  const showJoin = !loading && !user; // sign-up buttons are for visitors only

  return (
    <section aria-labelledby="audiences-title" className="py-12 sm:py-16">
      <div className={container}>
        <h2 id="audiences-title" className="text-2xl font-bold text-gray-900 sm:text-3xl">
          Who it is for
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {AUDIENCES.map((a) => (
            <article
              key={a.id}
              aria-labelledby={`${a.id}-title`}
              className="flex flex-col rounded-lg border border-gray-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <h3 id={`${a.id}-title`} className="text-xl font-semibold text-gray-900">
                {a.title}
              </h3>
              <p className="mt-1 text-sm text-gray-600">{a.intro}</p>
              <ul className="mt-4 flex-1 space-y-2">
                {a.benefits.map((b) => (
                  <li key={b} className="flex gap-2 text-gray-700">
                    <TickIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              {showJoin && (
                <Link to="/register" className={`${linkButton.primary} mt-6 self-start`}>
                  {a.cta}
                </Link>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
