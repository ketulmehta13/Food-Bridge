import { formatNumber } from './chartUtils.js';

/**
 * Ranked horizontal bars with the name and value written next to each bar (no axis needed).
 * items: [{ label, value, detail? }]
 */
export default function BarList({ items, unit = '', color = 'var(--viz-1)', emptyText = 'No data in this range.' }) {
  if (!items.length) return <p className="text-sm text-gray-600">{emptyText}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ol className="space-y-2.5">
      {items.map((item, i) => (
        <li key={item.label}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-gray-900">
              <span className="mr-1.5 text-gray-500">{i + 1}.</span>
              {item.label}
            </span>
            <span className="shrink-0 tabular-nums font-medium text-gray-900">
              {formatNumber(item.value)}
              {unit && ` ${unit}`}
              {item.detail && <span className="ml-1 font-normal text-gray-500">{item.detail}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-gray-100" aria-hidden>
            <div className="h-2 rounded-full" style={{ width: `${(item.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ol>
  );
}
