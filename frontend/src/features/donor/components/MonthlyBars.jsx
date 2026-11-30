// Simple horizontal bars (plain divs, no chart library) for meals saved per month.
const label = (month) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

export default function MonthlyBars({ months = [] }) {
  const max = Math.max(1, ...months.map((m) => m.mealsSaved));
  return (
    <ul className="space-y-1.5">
      {months.map((m) => (
        <li key={m.month} className="flex items-center gap-2 text-sm">
          <span className="w-16 shrink-0 text-gray-600">{label(m.month)}</span>
          <span className="h-4 flex-1 rounded bg-gray-100">
            <span
              className="block h-4 rounded bg-green-600"
              style={{ width: `${(m.mealsSaved / max) * 100}%` }}
              title={`${m.mealsSaved} meals`}
            />
          </span>
          <span className="w-20 shrink-0 text-right text-gray-700">{m.mealsSaved} meals</span>
        </li>
      ))}
    </ul>
  );
}
