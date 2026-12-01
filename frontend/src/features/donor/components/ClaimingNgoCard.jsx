import Card from '@/components/ui/Card.jsx';
import ReportButton from '@/components/shared/ReportButton.jsx';
import { REPORT_TARGET_TYPES } from '@/constants/index.js';
import { formatDateTime } from '@/utils/format.js';

/**
 * Who claimed the food. The API only sends this while the donation is claimed / picked up /
 * distributed, and only the NGO's id, name, organisation and phone. "Report NGO" lets the
 * donor tell the FoodBridge team about a problem with this NGO (late, rude, unsafe...).
 */
export default function ClaimingNgoCard({ donationId, claimedBy, claimedAt }) {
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
      {claimedBy._id && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
          <p className="text-sm text-gray-600">Problem with this NGO? Tell the FoodBridge team privately.</p>
          <ReportButton
            targetType={REPORT_TARGET_TYPES.USER}
            donationId={donationId}
            targetUserId={claimedBy._id}
            label="Report NGO"
          />
        </div>
      )}
    </Card>
  );
}
