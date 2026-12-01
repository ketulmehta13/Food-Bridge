import { Donation } from '../models/Donation.js';
import { ApiError } from '../utils/ApiError.js';
import { DONATION_STATUS } from '../constants/index.js';
import { transitionDonation } from './donationStatus.service.js';
import * as donationEvents from './donationEvents.service.js';
import { expireClaimRequests } from './claimRequest.service.js';

// Expire AVAILABLE donations whose best-before time has passed. Run by the expireDonations job.
// Time comes only from the server clock (or `now` injected by tests); no client input.

/**
 * @param {object} [opts]
 * @param {Date} [opts.now=new Date()]   the cut-off time
 * @param {number} [opts.batchSize=200]  donations per query
 * @param {number} [opts.maxBatches=20]  safety cap per run (the next run continues)
 * @returns {Promise<{ expired: number, skipped: number, failed: number, requestsExpired: number, durationMs: number }>}
 *   expired: moved to EXPIRED; skipped: changed by someone else first (e.g. claimed);
 *   failed: could not be expired, or expired but the donor alert failed;
 *   requestsExpired: part requests (claimRequest.service) the donor did not answer in time
 */
export const runExpireDonations = async ({ now = new Date(), batchSize = 200, maxBatches = 20 } = {}) => {
  const started = Date.now();
  const result = { expired: 0, skipped: 0, failed: 0 };
  const failedIds = []; // never retried in this run, so one bad document cannot loop

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const ids = await Donation.find({
      status: DONATION_STATUS.AVAILABLE,
      bestBefore: { $lte: now },
      _id: { $nin: failedIds },
    })
      .sort({ bestBefore: 1 })
      .limit(batchSize)
      .select('_id')
      .lean();
    if (ids.length === 0) break;

    for (const { _id } of ids) {
      let donation;
      try {
        donation = await transitionDonation({
          donationId: _id,
          from: [DONATION_STATUS.AVAILABLE],
          to: DONATION_STATUS.EXPIRED,
          extraFilter: { bestBefore: { $lte: now } },
          set: { expiredAt: now },
        });
      } catch (err) {
        if (err instanceof ApiError && (err.statusCode === 404 || err.statusCode === 409)) {
          result.skipped += 1; // claimed / cancelled / edited first
        } else {
          result.failed += 1;
          failedIds.push(_id);
          console.error(`Expiry of donation ${_id} failed: ${err.message}`);
        }
        continue;
      }

      result.expired += 1;
      const alerted = await donationEvents.expired(donation);
      if (!alerted) result.failed += 1;
    }
  }

  // Unanswered part requests run out too (same job, so jobs/index.js stays unchanged).
  let requestsExpired = 0;
  try {
    requestsExpired = await expireClaimRequests({ now });
  } catch (err) {
    console.error(`Expiry of part requests failed: ${err.message}`);
  }

  return { ...result, requestsExpired, durationMs: Date.now() - started };
};
