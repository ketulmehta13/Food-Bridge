import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { ApiError } from '../utils/ApiError.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import * as donationEvents from './donationEvents.service.js';
import { DONATION_STATUS, CLAIM_ACTIONS, NGO_LIMITS } from '../constants/index.js';

// No-show detection: an NGO claimed food but never confirmed the pickup. Owner: Ketul.
// Run by the detectNoShows job. Time comes only from the server clock (or `now` from tests).
//
// A claim is a no-show once its pickup window ended more than NO_SHOW_GRACE_MINUTES ago
// and it is still CLAIMED. The claim is released (back to AVAILABLE, claimer + OTP cleared,
// NO_SHOW in the history, donor and NGO told). If it is past best-before, the expiry job
// turns it into EXPIRED on its next run.

const S = DONATION_STATUS;
const MINUTE_MS = 60 * 1000;
const REASON = 'Pickup window ended without a confirmed pickup';

/**
 * @param {object} [opts]
 * @param {Date} [opts.now=new Date()]
 * @param {number} [opts.graceMinutes=NGO_LIMITS.NO_SHOW_GRACE_MINUTES]
 * @param {number} [opts.batchSize=200]  donations per query
 * @param {number} [opts.maxBatches=20]  safety cap per run (the next run continues)
 * @returns {Promise<{ released: number, skipped: number, failed: number, durationMs: number }>}
 *   released: claim ended as a no-show; skipped: changed by someone else first (e.g. picked
 *   up at the last second); failed: could not be released
 */
export const runDetectNoShows = async ({
  now = new Date(),
  graceMinutes = NGO_LIMITS.NO_SHOW_GRACE_MINUTES,
  batchSize = 200,
  maxBatches = 20,
} = {}) => {
  const started = Date.now();
  const cutoff = new Date(now.getTime() - graceMinutes * MINUTE_MS);
  const result = { released: 0, skipped: 0, failed: 0 };
  const failedIds = []; // never retried in this run, so one bad document cannot loop

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const ids = await Donation.find({
      status: S.CLAIMED,
      'pickupWindow.end': { $lte: cutoff },
      _id: { $nin: failedIds },
    })
      .sort({ 'pickupWindow.end': 1 })
      .limit(batchSize)
      .select('_id')
      .lean();
    if (ids.length === 0) break;

    for (const { _id } of ids) {
      try {
        let before;
        await mongoose.connection.transaction(async (session) => {
          before = await transitionDonation({
            donationId: _id,
            from: [S.CLAIMED],
            to: S.AVAILABLE,
            // Re-checked inside the update: a pickup confirmed meanwhile wins.
            extraFilter: { 'pickupWindow.end': { $lte: cutoff } },
            set: { otpAttempts: 0 },
            unset: ['claimedBy', 'claimedAt', 'pickupOtpHash', 'otpGeneratedAt'],
            returnDocument: 'before',
            session,
          });
          await logClaimAction({
            donation: _id,
            ngo: before.claimedBy, // no actor: done by the system
            action: CLAIM_ACTIONS.NO_SHOW,
            reason: REASON,
            session,
          });
        });
        result.released += 1;

        const after = { ...before.toObject(), status: S.AVAILABLE, claimedBy: undefined };
        await donationEvents.released(after, { ngoId: String(before.claimedBy), noShow: true });
      } catch (err) {
        if (err instanceof ApiError && (err.statusCode === 404 || err.statusCode === 409)) {
          result.skipped += 1; // picked up / cancelled between the find and the update
        } else {
          result.failed += 1;
          failedIds.push(_id);
          console.error(`detectNoShows: could not release ${_id}: ${err.message}`);
        }
      }
    }
    if (ids.length < batchSize) break;
  }

  return { ...result, durationMs: Date.now() - started };
};
