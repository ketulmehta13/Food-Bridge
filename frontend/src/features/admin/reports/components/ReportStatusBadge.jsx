import { STATUS_STYLES, STATUS_TEXT } from '../reportConstants.js';

/** Report status pill: the text carries the meaning, the colour only helps. */
export default function ReportStatusBadge({ status, className = '' }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status] ?? STATUS_STYLES.DISMISSED} ${className}`}
    >
      {STATUS_TEXT[status] ?? status}
    </span>
  );
}
