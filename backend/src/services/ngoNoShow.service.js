import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import * as donationEvents from './donationEvents.service.js';
import { notify, notifyMany } from './notification.service.js';
import { suspendUser } from './admin.users.service.js';
import { DONATION_STATUS, CLAIM_ACTIONS, NGO_LIMITS, NOTIFICATION_TYPES, ROLES } from '../constants/index.js';

// No-show detection: an NGO claimed food but never confirmed the pickup. Owner: Ketul.
// Run by the detectNoShows job. Time comes only from the server clock (or `now` from tests).
//
// A claim is a no-show once its pickup window ended more than NO_SHOW_GRACE_MINUTES ago
// and it is still CLAIMED. The claim is released (back to AVAILABLE, claimer + OTP cleared,
// NO_SHOW in the history, donor and NGO told). If it is past best-before, the expiry job
// turns it into EXPIRED on its next run.
//
// Strikes (task 8): each no-show adds a strike to the NGO in the same transaction. At
// NGO_LIMITS.MAX_STRIKES the NGO is suspended through suspendUser() (actor = the system)
// and every admin is notified.

const S = DONATION_STATUS;
const MINUTE_MS = 60 * 1000;
const REASON = 'Pickup window ended without a confirmed pickup';

/**
 * @param {object} [opts]
 * @param {Date} [opts.now=new Date()]
 * @param {number} [opts.graceMinutes=NGO_LIMITS.NO_SHOW_GRACE_MINUTES]
 * @param {number} [opts.batchSize=200]  donations per query
 * @param {number} [opts.maxBatches=20]  safety cap per run (the next run continues)
 * @returns {Promise<{ released, skipped, failed, strikes, suspended, durationMs }>}
 *   released: claim ended as a no-show; skipped: changed by someone else first (e.g. picked
 *   up at the last second); failed: could not be released; strikes: strikes given;
 *   suspended: NGOs suspended automatically in this run
 */
export const runDetectNoShows = async ({
  now = new Date(),
  graceMinutes = NGO_LIMITS.NO_SHOW_GRACE_MINUTES,
  batchSize = 200,
  maxBatches = 20,
} = {}) => {
  const started = Date.now();
  const cutoff = new Date(now.getTime() - graceMinutes * MINUTE_MS);
  const result = { released: 0, skipped: 0, failed: 0, strikes: 0, suspended: 0 };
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
        let ngo;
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
          ngo = await User.findOneAndUpdate(
            { _id: before.claimedBy },
            { $inc: { strikes: 1 }, $set: { lastStrikeAt: now } },
            { returnDocument: 'after', session, projection: { name: 1, isActive: 1, strikes: 1, 'ngoProfile.orgName': 1 } }
          ).lean();
        });
        result.released += 1;
        if (ngo) result.strikes += 1;

        const after = { ...before.toObject(), status: S.AVAILABLE, claimedBy: undefined };
        await donationEvents.released(after, { ngoId: String(before.claimedBy), noShow: true });
        if (ngo && (await applyStrike(ngo))) result.suspended += 1;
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

/**
 * After a no-show strike is saved: warn the NGO, or at MAX_STRIKES suspend it (actor = the
 * system) and tell every admin. Never throws.
 * @param {{ _id, name, isActive, strikes, ngoProfile? }} ngo the NGO after the strike
 * @returns {Promise<boolean>} true if the NGO was suspended now
 */
const applyStrike = async (ngo) => {
  const max = NGO_LIMITS.MAX_STRIKES;
  const id = String(ngo._id);
  const orgName = ngo.ngoProfile?.orgName || ngo.name;
  try {
    if (ngo.strikes < max) {
      await notify(id, {
        type: NOTIFICATION_TYPES.GENERAL,
        title: `No-show strike ${ngo.strikes} of ${max}`,
        message: `You claimed food but did not confirm the pickup in time. At ${max} strikes your account is suspended automatically. Release a claim if you cannot collect it.`,
      });
      return false;
    }
    if (!ngo.isActive) return false; // already suspended

    await suspendUser(id, {
      reason: `Automatic: ${ngo.strikes} no-shows (claimed food was not picked up)`,
    });
    const admins = await User.find({ role: ROLES.ADMIN, isActive: true }).select('_id').lean();
    await notifyMany(
      admins.map((a) => a._id),
      {
        type: NOTIFICATION_TYPES.GENERAL,
        title: 'NGO suspended automatically',
        message: `${orgName} reached ${ngo.strikes} no-shows and was suspended. Review it in Admin > Users.`,
        data: { userId: id },
      },
      { email: true }
    );
    return true;
  } catch (err) {
    // 409: suspended by an admin at the same moment. Anything else is logged, never thrown.
    if (!(err instanceof ApiError && err.statusCode === 409)) {
      console.error(`detectNoShows: strike handling failed for ${id}: ${err.message}`);
    }
    return false;
  }
};
