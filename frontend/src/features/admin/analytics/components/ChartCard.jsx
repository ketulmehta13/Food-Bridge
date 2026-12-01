import { useId } from 'react';

/**
 * A chart in a card: title (with units), optional subtitle, a text legend (identity is never
 * colour alone), the chart, and a "Show the numbers" table (the accessible / exact view).
 *
 * legend: [{ label, color }]   table: { columns: string[], rows: (string|number)[][] }
 */
export default function ChartCard({ title, subtitle, legend, table, children }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="min-w-0 rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 id={titleId} className="font-semibold text-gray-900">
        {title}
      </h2>
      {subtitle && <p className="mt-0.5 text-sm text-gray-600">{subtitle}</p>}
      {legend?.length > 1 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700" aria-label="Legend">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} aria-hidden />
              {l.label}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3">{children}</div>
      {table && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-brand-dark">Show the numbers</summary>
          <div className="mt-2 max-h-72 overflow-auto rounded-md border border-gray-200">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">{title}</caption>
              <thead className="sticky top-0 bg-gray-50 text-gray-600">
                <tr>
                  {table.columns.map((c, i) => (
                    <th key={c} scope="col" className={`px-3 py-1.5 font-medium ${i ? 'text-right' : ''}`}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {table.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, i) =>
                      i === 0 ? (
                        <th key={i} scope="row" className="px-3 py-1 font-normal text-gray-700">
                          {cell}
                        </th>
                      ) : (
                        <td key={i} className="px-3 py-1 text-right tabular-nums text-gray-900">
                          {cell}
                        </td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
