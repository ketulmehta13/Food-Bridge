import BucketChart from './BucketChart.jsx';
import { formatNumber, scaleFor, topRoundedBar } from './chartUtils.js';

/**
 * Side-by-side bars per bucket (a few series). series: [{ key, label, color }].
 * Bars in a group are separated by a 2px gap; each has 4px rounded top corners.
 */
export default function GroupedBars({ rows, series, unit, ariaLabel, height }) {
  const scale = scaleFor(Math.max(0, ...rows.flatMap((r) => series.map((s) => r[s.key] ?? 0))));

  return (
    <BucketChart
      buckets={rows.map((r) => r.bucket)}
      unit={unit}
      scale={scale}
      height={height}
      ariaLabel={ariaLabel}
      renderMarks={({ x, band, y, baseY }) =>
        rows.map((r, i) => {
          const groupW = Math.max(4, Math.min(36, band * 0.75));
          const gap = 2;
          const w = (groupW - gap * (series.length - 1)) / series.length;
          const left = x(i) + (band - groupW) / 2;
          return series.map((s, si) => {
            const v = r[s.key] ?? 0;
            if (!v) return null;
            const top = y(v);
            return <path key={`${r.bucket}-${s.key}`} d={topRoundedBar(left + si * (w + gap), top, w, baseY - top)} fill={s.color} />;
          });
        })
      }
      tooltip={(i) => (
        <ul className="space-y-0.5">
          {series.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden />
                {s.label}
              </span>
              <span className="tabular-nums">{formatNumber(rows[i][s.key])}</span>
            </li>
          ))}
        </ul>
      )}
    />
  );
}
