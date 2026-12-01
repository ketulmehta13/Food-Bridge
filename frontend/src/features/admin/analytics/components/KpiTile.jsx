/** One headline number with its label and a short explanation (a stat tile, not a chart). */
export default function KpiTile({ label, value, hint }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <dt className="text-sm font-medium text-gray-600">{label}</dt>
      <dd className="mt-1">
        <span className="block text-2xl font-bold tabular-nums text-gray-900">{value}</span>
        {hint && <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>}
      </dd>
    </div>
  );
}
