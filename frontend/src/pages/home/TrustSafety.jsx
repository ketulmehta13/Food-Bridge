import { ChecklistIcon, ClockIcon, FlagIcon, LockIcon, ShieldIcon } from './icons.jsx';
import { container } from './styles.js';

// How FoodBridge keeps food and people safe. Each point describes a real rule of the platform.
const POINTS = [
  {
    Icon: ShieldIcon,
    title: 'Verified NGOs only',
    text: 'An NGO can claim food only after our team has checked its registration documents.',
  },
  {
    Icon: ChecklistIcon,
    title: 'Safety checklist on every post',
    text: 'Donors confirm the food was prepared hygienically, stored safely, packed and covered, and is not spoiled.',
  },
  {
    Icon: LockIcon,
    title: 'OTP-confirmed handover',
    text: 'Food changes hands only when the volunteer enters the one-time code the donor gives them in person.',
  },
  {
    Icon: ClockIcon,
    title: 'Unclaimed food expires',
    text: 'Food that is not picked up before its best-before time is taken down automatically, so nobody collects it too late.',
  },
  {
    Icon: FlagIcon,
    title: 'Report anything unsafe',
    text: 'Unsafe food or behaviour can be reported to the FoodBridge team, who review every report.',
  },
];

export default function TrustSafety() {
  return (
    <section aria-labelledby="trust-title" className="py-12 sm:py-16">
      <div className={container}>
        <h2 id="trust-title" className="text-2xl font-bold text-gray-900 sm:text-3xl">
          Trust &amp; safety
        </h2>
        <p className="mt-2 text-gray-600">Food is only good if it is safe. These rules apply to every donation.</p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {POINTS.map(({ Icon, title, text }) => (
            <li key={title} className="flex gap-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-light text-brand-dark">
                <Icon className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-semibold text-gray-900">{title}</h3>
                <p className="mt-1 text-sm text-gray-600">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
