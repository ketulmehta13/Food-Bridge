import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { DONATION_STATUS } from '../constants/index.js';
import { LIST_FIELDS, toListItem } from './donor.service.js';

// Donor dashboard summary. Owner: Jay. Always scoped to the donor.

const ACTIVE = [DONATION_STATUS.AVAILABLE, DONATION_STATUS.CLAIMED];

/**
 * Counts of the donor's donations per status (every status present, 0 if none) and up to 5
 * active donations (AVAILABLE / CLAIMED), soonest best-before first.
 * @param {string} donorId
 * @returns {Promise<{ countsByStatus: Record<string, number>, activeDonations: object[] }>}
 */
export const getDonorSummary = async (donorId) => {
  const donor = new mongoose.Types.ObjectId(String(donorId));
  const [groups, active] = await Promise.all([
    Donation.aggregate([{ $match: { donor } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Donation.find({ donor, status: { $in: ACTIVE } })
      .sort({ bestBefore: 1, _id: 1 })
      .limit(5)
      .select(LIST_FIELDS)
      .lean(),
  ]);

  const countsByStatus = Object.fromEntries(Object.values(DONATION_STATUS).map((s) => [s, 0]));
  for (const { _id, count } of groups) if (_id in countsByStatus) countsByStatus[_id] = count;

  return { countsByStatus, activeDonations: active.map(toListItem) };
};
