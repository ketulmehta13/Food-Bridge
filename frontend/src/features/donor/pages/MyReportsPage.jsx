import { Link, useSearchParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import useAsync from '@/hooks/useAsync.js';
import { listMyReports } from '@/api/reports.api.js';
import { REPORT_STATUS } from '@/constants/index.js';
import { formatDateTime, label } from '@/utils/format.js';
import { SkeletonCards } from '../components/Skeleton.jsx';

// My reports (/donor/reports): what I reported, its status and, once closed, the team's note.
const PAGE_SIZE = 10;

// Status pill: text + colour (the text alone carries the meaning).
const STATUS_STYLES = {
  [REPORT_STATUS.OPEN]: 'bg-amber-100 text-amber-800 ring-amber-600/20',
  [REPORT_STATUS.IN_REVIEW]: 'bg-blue-100 text-blue-800 ring-blue-600/20',
  [REPORT_STATUS.RESOLVED]: 'bg-green-100 text-green-800 ring-green-600/20',
  [REPORT_STATUS.DISMISSED]: 'bg-gray-100 text-gray-700 ring-gray-500/20',
};
const STATUS_TEXT = {
  [REPORT_STATUS.OPEN]: 'Open',
  [REPORT_STATUS.IN_REVIEW]: 'In review',
  [REPORT_STATUS.RESOLVED]: 'Resolved',
  [REPORT_STATUS.DISMISSED]: 'Closed, no action',
};

function ReportStatusBadge({ status }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status] ?? STATUS_STYLES.DISMISSED}`}>
      {STATUS_TEXT[status] ?? label(status)}
    </span>
  );
}

export default function MyReportsPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const { data, error, loading } = useAsync(() => listMyReports({ page, limit: PAGE_SIZE }), [page]);
  const items = data?.items ?? [];

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">My reports</h1>
      <p className="mt-1 text-sm text-gray-600">
        Problems you reported to the FoodBridge team. You can report an NGO from the donation&apos;s page.
      </p>

      <div className="mt-4 space-y-3">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data && <SkeletonCards count={3} className="h-28" />}
        {data && items.length === 0 && (
          <EmptyState title="No reports yet">
            If an NGO does not turn up or something goes wrong, open the donation and use &quot;Report NGO&quot;.
          </EmptyState>
        )}
        {items.length > 0 && (
          <ul className="space-y-3">
            {items.map((r) => (
              <li key={r._id} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900">
                      {label(r.reason)}
                      <span className="ml-2 text-xs font-normal text-gray-500">
                        about {r.targetType === 'USER' ? 'an NGO' : 'the food'}
                      </span>
                    </p>
                    {r.donation && (
                      <Link to={`/donor/donations/${r.donation._id}`} className="text-sm font-medium text-brand-dark underline">
                        {r.donation.summary || 'Open donation'}
                      </Link>
                    )}
                  </div>
                  <ReportStatusBadge status={r.status} />
                </div>
                <p className="mt-2 whitespace-pre-line break-words text-sm text-gray-700">{r.description}</p>
                {r.resolution?.note && (
                  <div className="mt-3 rounded-md bg-gray-50 p-3 text-sm">
                    <p className="font-medium text-gray-900">Note from the FoodBridge team</p>
                    <p className="mt-0.5 whitespace-pre-line text-gray-700">{r.resolution.note}</p>
                  </div>
                )}
                <p className="mt-2 text-xs text-gray-500">
                  Sent {formatDateTime(r.createdAt)}
                  {r.hasEvidence && ' · photo attached'}
                  {r.resolution?.at && ` · closed ${formatDateTime(r.resolution.at)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
        {data?.pagination && (
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            disabled={loading}
            onChange={(p) => setParams(p > 1 ? { page: String(p) } : {})}
          />
        )}
      </div>
    </main>
  );
}
