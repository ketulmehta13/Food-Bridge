import { AlertNearbyIcon, DistributeIcon, OtpIcon, PostFoodIcon } from './icons.jsx';
import { container } from './styles.js';

// The four steps a donation goes through.
const STEPS = [
  {
    Icon: PostFoodIcon,
    title: 'A donor posts food',
    text: 'What it is, how many it feeds, when it can be picked up, and a food-safety checklist confirmed for every post.',
  },
  {
    Icon: AlertNearbyIcon,
    title: 'Nearby NGOs are alerted',
    text: 'Verified NGOs whose service area covers the pickup point get an instant alert. The first to claim it collects it.',
  },
  {
    Icon: OtpIcon,
    title: 'Pickup with a one-time code',
    text: 'The donor shares a 6-digit code only when the volunteer arrives. Entering it confirms the right person took the food.',
  },
  {
    Icon: DistributeIcon,
    title: 'Food is shared, impact counted',
    text: 'The NGO serves the meals and records how many people were fed. Meals, kilograms and CO₂ saved update automatically.',
  },
];

export default function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="border-y border-gray-200 bg-white py-12 sm:py-16">
      <div className={container}>
        <h2 id="how-title" className="text-2xl font-bold text-gray-900 sm:text-3xl">
          How it works
        </h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ Icon, title, text }, i) => (
            <li key={title} className="relative">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-light text-brand-dark">
                  <Icon className="h-6 w-6" />
                </span>
                <span className="text-sm font-semibold text-gray-500">Step {i + 1}</span>
              </div>
              <h3 className="mt-3 font-semibold text-gray-900">{title}</h3>
              <p className="mt-1 text-sm text-gray-600">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
