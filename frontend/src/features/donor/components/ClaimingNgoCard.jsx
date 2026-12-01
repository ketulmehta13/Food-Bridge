import Card from '@/components/ui/Card.jsx';
import { formatDateTime } from '@/utils/format.js';

/**
 * Who claimed the food. The API only sends this once the donation is claimed, and only
 * the NGO's name, organisation and phone (nothing else about the NGO).
 */
export default function ClaimingNgoCard({ claimedBy, claimedAt }) {
  if (!claimedBy) return null;
  const phone = claimedBy.phone;
  return (
    <Card title="Claimed by" subtitle={claimedAt ? `Claimed ${formatDateTime(claimedAt)}` : undefined}>
      <p className="font-semibold text-gray-900">{claimedBy.orgName || claimedBy.name}</p>
      {claimedBy.orgName && <p className="text-sm text-gray-600">Contact: {claimedBy.name}</p>}
      {phone ? (
        <a
          href={`tel:${phone.replace(/[^\d+]/g, '')}`}
          className="mt-2 inline-flex items-center gap-2 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-brand-dark hover:bg-gray-50"
        >
          <span aria-hidden>📞</span> Call {phone}
        </a>
      ) : (
        <p className="mt-1 text-sm text-gray-500">No phone number shared.</p>
      )}
    </Card>
  );
}
