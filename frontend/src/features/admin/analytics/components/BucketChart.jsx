import { useRef, useState } from 'react';
import { bucketLabel, formatNumber, useWidth } from './chartUtils.js';

/**
 * Frame for every time-bucket chart: y gridlines + labels, x labels (thinned so they never
 * collide), one hit area per bucket (wider than the mark), a tooltip on hover / focus, and
 * keyboard support (focus the chart, then ← → to move, Esc to hide).
 *
 * scale = { max, ticks } from scaleFor(). renderMarks({ x, band, y, baseY, active }) draws the marks.
 * tooltip(index) returns the tooltip content for a bucket.
 */
const MARGIN = { top: 10, right: 8, bottom: 26, left: 44 };

export default function BucketChart({
  buckets,
  unit,
  scale,
  height = 220,
  ariaLabel,
  renderMarks,
  tooltip,
  crosshair = false,
}) {
  const wrapRef = useRef(null);
  const width = useWidth(wrapRef);
  const [active, setActive] = useState(null);

  const plotW = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const band = buckets.length ? plotW / buckets.length : 0;
  const x = (i) => MARGIN.left + i * band;
  const y = (v) => MARGIN.top + plotH - (v / scale.max) * plotH;

  // Show an x label every `step` buckets so labels stay >= ~56 px apart.
  const step = Math.max(1, Math.ceil(56 / Math.max(band, 1)));

  const onKeyDown = (e) => {
    if (!buckets.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      setActive((i) => Math.min(buckets.length - 1, Math.max(0, (i ?? (dir > 0 ? -1 : buckets.length)) + dir)));
    } else if (e.key === 'Escape') setActive(null);
  };

  // The tooltip sits BESIDE the hovered bucket (right of it, or left when near the right edge), not on top of its marks.
  const TIP_W = 176;
  const tipLeft =
    active === null ? 0 : x(active) + band + 8 + TIP_W <= width ? x(active) + band + 8 : Math.max(0, x(active) - 8 - TIP_W);

  return (
    <div ref={wrapRef} className="relative w-full min-w-0 overflow-hidden">
      <div
        role="group"
        aria-label={`${ariaLabel}. Focus and use the left and right arrow keys to read each ${unit}.`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={() => setActive((i) => i ?? buckets.length - 1)}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="viz-plot"
      >
        {width > 0 && (
          <svg width={width} height={height} className="block" aria-hidden="true" focusable="false">
            {scale.ticks.map((t) => (
              <g key={t}>
                <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={t === 0 ? 1.5 : 1} />
                <text x={MARGIN.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--viz-axis)">
                  {formatNumber(t)}
                </text>
              </g>
            ))}
            {/* Labels counted back from the newest bucket, so it is always labelled and spacing is even. */}
            {buckets.map((key, i) =>
              (buckets.length - 1 - i) % step === 0 ? (
                <text key={key} x={x(i) + band / 2} y={height - 8} textAnchor="middle" fontSize="11" fill="var(--viz-axis)">
                  {bucketLabel(key, unit)}
                </text>
              ) : null
            )}
            {crosshair && active !== null && (
              <line x1={x(active) + band / 2} x2={x(active) + band / 2} y1={MARGIN.top} y2={MARGIN.top + plotH} stroke="var(--viz-axis)" strokeWidth="1" strokeDasharray="3 3" />
            )}
            {buckets.map((key, i) => (
              <rect
                key={`hit-${key}`}
                className={`viz-hit ${!crosshair && active === i ? 'is-active' : ''}`}
                x={x(i)}
                y={MARGIN.top}
                width={band}
                height={plotH}
                onMouseEnter={() => setActive(i)}
              />
            ))}
            <g pointerEvents="none">{renderMarks({ x, band, y, plotH, baseY: MARGIN.top + plotH, active })}</g>
          </svg>
        )}
      </div>
      <div aria-live="polite" className="sr-only">
        {active !== null && (
          <>
            {bucketLabel(buckets[active], unit, true)}: {tooltip(active)}
          </>
        )}
      </div>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-44 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 shadow-lg"
          style={{ left: tipLeft }}
          aria-hidden="true"
        >
          <p className="mb-1 font-semibold">{bucketLabel(buckets[active], unit, true)}</p>
          {tooltip(active)}
        </div>
      )}
    </div>
  );
}
