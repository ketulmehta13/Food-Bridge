import BucketChart from './BucketChart.jsx';
import { formatNumber, scaleFor, topRoundedBar } from './chartUtils.js';

/**
 * Stacked bars per bucket. series: [{ key, label, color }] in stacking order (bottom first).
 * rows: [{ bucket, [key]: number }]. Segments are separated by a 2px surface gap; only the
 * top segment gets rounded corners; bars sit on the axis.
 */
export default function StackedBars({ rows, series, unit, ariaLabel, height }) {
  const totals = rows.map((r) => series.reduce((sum, s) => sum + (r[s.key] ?? 0), 0));
  const scale = scaleFor(Math.max(0, ...totals));

  return (
    <BucketChart
      buckets={rows.map((r) => r.bucket)}
      unit={unit}
      scale={scale}
      height={height}
      ariaLabel={ariaLabel}
      renderMarks={({ x, band, y, baseY }) =>
        rows.map((r, i) => {
          const w = Math.max(2, Math.min(28, band * 0.7));
          const left = x(i) + (band - w) / 2;
          const topIndex = series.map((s) => (r[s.key] ?? 0) > 0).lastIndexOf(true);
          let acc = 0;
          return series.map((s, si) => {
            const v = r[s.key] ?? 0;
            if (!v) return null;
            const yTop = y(acc + v);
            const yBottom = acc === 0 ? baseY : y(acc) - 2; // 2px surface gap above the segment below
            acc += v;
            const h = Math.max(1, yBottom - yTop);
            return si === topIndex ? (
              <path key={`${r.bucket}-${s.key}`} d={topRoundedBar(left, yTop, w, h)} fill={s.color} />
            ) : (
              <rect key={`${r.bucket}-${s.key}`} x={left} y={yTop} width={w} height={h} fill={s.color} />
            );
          });
        })
      }
      tooltip={(i) => (
        <ul className="space-y-0.5">
          {series
            .filter((s) => rows[i][s.key])
            .map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </span>
                <span className="tabular-nums">{formatNumber(rows[i][s.key])}</span>
              </li>
            ))}
          <li className="flex justify-between gap-2 border-t border-gray-200 pt-0.5 font-medium">
            <span>Total</span>
            <span className="tabular-nums">{formatNumber(totals[i])}</span>
          </li>
        </ul>
      )}
    />
  );
}
