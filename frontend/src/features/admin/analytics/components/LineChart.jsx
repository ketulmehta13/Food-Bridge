import BucketChart from './BucketChart.jsx';
import { formatNumber, scaleFor } from './chartUtils.js';

/**
 * One series over time: a 2px line, an 8px marker on the hovered / focused bucket and a
 * dashed crosshair. rows: [{ bucket, [valueKey]: number, ... }].
 * tooltipRows(row) returns [[label, value]] lines for the tooltip.
 */
export default function LineChart({ rows, valueKey, unit, color = 'var(--viz-1)', ariaLabel, tooltipRows, height }) {
  const scale = scaleFor(Math.max(0, ...rows.map((r) => r[valueKey] ?? 0)));

  return (
    <BucketChart
      buckets={rows.map((r) => r.bucket)}
      unit={unit}
      scale={scale}
      height={height}
      ariaLabel={ariaLabel}
      crosshair
      renderMarks={({ x, band, y, active }) => {
        const points = rows.map((r, i) => [x(i) + band / 2, y(r[valueKey] ?? 0)]);
        const d = points.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join(' ');
        return (
          <>
            <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {rows.length <= 31 &&
              points.map(([px, py], i) => <circle key={rows[i].bucket} cx={px} cy={py} r="2" fill={color} />)}
            {active !== null && (
              <circle cx={points[active][0]} cy={points[active][1]} r="4.5" fill={color} stroke="var(--viz-surface)" strokeWidth="2" />
            )}
          </>
        );
      }}
      tooltip={(i) => (
        <ul className="space-y-0.5">
          {tooltipRows(rows[i]).map(([text, value]) => (
            <li key={text} className="flex justify-between gap-2">
              <span>{text}</span>
              <span className="tabular-nums font-medium">{typeof value === 'number' ? formatNumber(value, 2) : value}</span>
            </li>
          ))}
        </ul>
      )}
    />
  );
}
