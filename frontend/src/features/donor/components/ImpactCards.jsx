// Four impact numbers (meals, kg, CO2, donations) for all-time and this month.
const CARDS = [
  ['mealsSaved', 'Meals saved', ''],
  ['kgSaved', 'Food saved', ' kg'],
  ['co2AvoidedKg', 'CO₂ avoided (est.)', ' kg'],
  ['donationsCount', 'Donations completed', ''],
];

const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString() : Number(n ?? 0).toFixed(2));

export default function ImpactCards({ allTime, thisMonth }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {CARDS.map(([key, label, unit]) => (
        <div key={key} className="rounded-lg border border-green-200 bg-green-50 p-4">
          <p className="text-xs uppercase tracking-wide text-green-800">{label}</p>
          <p className="mt-1 text-2xl font-bold text-green-900">
            {fmt(allTime?.[key] ?? 0)}
            {unit}
          </p>
          <p className="text-xs text-green-800">
            This month: {fmt(thisMonth?.[key] ?? 0)}
            {unit}
          </p>
        </div>
      ))}
    </div>
  );
}
