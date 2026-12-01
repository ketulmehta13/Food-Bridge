import { User } from '../models/User.js';
import { emitToUser } from '../sockets/emitter.js';
import { notify, notifyMany } from './notification.service.js';
import { recordImpact } from './impact.service.js';
import { closePendingRequests } from './claimRequest.service.js';
import {
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../constants/index.js';

// The ONE place that decides who hears about what happens to a donation.
// Call these AFTER the database write/transaction commits. They never throw: a failed
// alert is logged and must never fail the request that caused it.

const SEARCH_RADIUS_KM = 100; // outer search; each NGO's own serviceRadiusKm then applies
const DEFAULT_SERVICE_RADIUS_KM = 10; // User model default
const MAX_ALERTED_NGOS = 500;
/** Email only the nearest NGOs per new donation (SMTP providers limit daily volume). */
export const MAX_NEW_DONATION_EMAILS = 50;

/** Run an event handler without ever throwing. Resolves true on success, false on failure. */
const safely = (name, fn) => async (...args) => {
  try {
    await fn(...args);
    return true;
  } catch (err) {
    console.error(`donationEvents.${name} failed: ${err.message}`);
    return false;
  }
};

/**
 * Verified, active NGOs whose own service radius covers the donation, nearest first.
 * @param {{ location: { type: 'Point', coordinates: number[] } }} donation
 * @returns {Promise<Array<{ id: string, distanceKm: number }>>}
 */
export const findNearbyNgoIds = async (donation) => {
  if (!donation?.location?.coordinates) return [];
  const rows = await User.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: donation.location.coordinates },
        distanceField: 'distanceMeters',
        maxDistance: SEARCH_RADIUS_KM * 1000,
        spherical: true,
        query: {
          role: ROLES.USER,
          userType: USER_TYPES.NGO,
          verificationStatus: VERIFICATION_STATUS.VERIFIED,
          isActive: true,
        },
      },
    },
    {
      $match: {
        $expr: {
          $lte: [
            '$distanceMeters',
            { $multiply: [{ $ifNull: ['$ngoProfile.serviceRadiusKm', DEFAULT_SERVICE_RADIUS_KM] }, 1000] },
          ],
        },
      },
    },
    { $limit: MAX_ALERTED_NGOS },
    { $project: { _id: 1, distanceMeters: 1 } },
  ]);
  return rows.map((r) => ({ id: String(r._id), distanceKm: r.distanceMeters / 1000 }));
};

/** Round to the nearest 0.5 km so the exact location can't be worked out. */
const approxKm = (km) => (km === undefined ? undefined : Math.max(0.5, Math.round(km * 2) / 2));

/**
 * What an NGO may see about a donation before claiming it. Built from an allow-list:
 * never contactPhone, address.line1, pincode, exact coordinates or donor details.
 * @param {object} donation
 * @param {number} [distanceKm] distance from the receiving NGO
 */
export const toPublicDonationPayload = (donation, distanceKm) => ({
  id: String(donation._id),
  items: (donation.items ?? []).map(({ name, quantity, unit }) => ({ name, quantity, unit })),
  totalServings: donation.totalServings,
  foodType: donation.foodType,
  category: donation.category,
  bestBefore: donation.bestBefore,
  pickupWindow: donation.pickupWindow
    ? { start: donation.pickupWindow.start, end: donation.pickupWindow.end }
    : undefined,
  city: donation.address?.city,
  distanceKm: approxKm(distanceKm),
  photoUrl: donation.photos?.[0]?.url ?? null,
});

const summary = (donation) =>
  (donation.items ?? []).map((i) => i.name).slice(0, 3).join(', ') || 'Food';

/** A new donation was posted: alert nearby NGOs (in-app, live; email to the nearest only). */
export const created = safely('created', async (donation) => {
  const ngos = await findNearbyNgoIds(donation);
  if (ngos.length === 0) return;
  const ids = ngos.map((n) => n.id);
  await notifyMany(
    ids,
    {
      type: T.DONATION_NEW,
      title: 'New food available nearby',
      message: `${summary(donation)} — ${donation.totalServings} servings in ${donation.address?.city ?? 'your area'}.`,
      data: { donationId: donation._id },
    },
    { email: true, emailUserIds: ids.slice(0, MAX_NEW_DONATION_EMAILS) }
  );
  for (const ngo of ngos) {
    emitToUser(ngo.id, E.DONATION_NEW, toPublicDonationPayload(donation, ngo.distanceKm));
  }
});

/**
 * The donor cancelled, or an admin removed the donation (byAdmin: true, Task 9).
 * Tells the claiming NGO (if any) and removes it from nearby feeds. When an admin removed it,
 * the donor is told too (in-app, live, email). The admin is never named.
 */
export const cancelled = safely('cancelled', async (donation, { previousStatus, claimedBy, reason, byAdmin = false } = {}) => {
  await closePendingRequests(donation._id, 'The donation was cancelled');
  if (previousStatus === DONATION_STATUS.CLAIMED && claimedBy) {
    await notify(
      claimedBy,
      {
        type: T.DONATION_CANCELLED,
        title: byAdmin ? 'Donation removed by FoodBridge' : 'Donation cancelled by the donor',
        message: byAdmin
          ? `FoodBridge removed "${summary(donation)}", so you no longer need to collect it. Reason: ${reason}`
          : `The donor cancelled "${summary(donation)}". Reason: ${reason ?? 'not given'}`,
        data: { donationId: donation._id },
      },
      { email: true }
    );
    emitToUser(claimedBy, E.DONATION_CANCELLED, { id: String(donation._id), reason: reason ?? null });
  }
  if (byAdmin) {
    await notify(
      donation.donor,
      {
        type: T.DONATION_CANCELLED,
        title: 'Your donation was removed by FoodBridge',
        message: `Your donation was removed by FoodBridge: ${reason}`,
        data: { donationId: donation._id },
      },
      { email: true }
    );
    emitToUser(donation.donor, E.DONATION_CANCELLED, { id: String(donation._id), reason });
  }
  const ngos = await findNearbyNgoIds(donation);
  for (const ngo of ngos) emitToUser(ngo.id, E.DONATION_REMOVED, { id: String(donation._id) });
});

/** An NGO claimed (called by the NGO claim flow). Tell the donor; remove it from other feeds. */
export const claimed = safely('claimed', async (donation) => {
  await closePendingRequests(donation._id, 'Another NGO claimed all of this food');
  await notify(
    donation.donor,
    {
      type: T.DONATION_CLAIMED,
      title: 'Your donation was claimed',
      message: `An NGO claimed "${summary(donation)}". Generate the pickup OTP when they arrive.`,
      data: { donationId: donation._id },
    },
    { email: true }
  );
  emitToUser(donation.donor, E.DONATION_CLAIMED, { id: String(donation._id), status: donation.status });
  const ngos = await findNearbyNgoIds(donation);
  for (const ngo of ngos) {
    if (ngo.id !== String(donation.claimedBy)) {
      emitToUser(ngo.id, E.DONATION_REMOVED, { id: String(donation._id) });
    }
  }
});

/**
 * A claim ended without pickup (call after the release commits). Added by Ketul for
 * the NGO unclaim flow and the no-show job.
 * - Tells the donor (in-app, live).
 * - No-show: also tells the NGO that its claim was released.
 * - If the food can still be collected, re-announces it live (donation:new) to nearby NGOs.
 *   No new in-app notifications for them, so a released claim doesn't spam everyone again.
 *
 * @param {object} donation the donation AFTER the release (status AVAILABLE)
 * @param {{ ngoId: string, reason?: string, noShow?: boolean }} opts
 */
export const released = safely('released', async (donation, { ngoId, reason, noShow = false } = {}) => {
  const what = summary(donation);
  await notify(donation.donor, {
    type: T.DONATION_RELEASED,
    title: noShow ? 'The NGO did not pick up your donation' : 'An NGO released your donation',
    message: noShow
      ? `The NGO did not collect "${what}" before the pickup window ended, so the claim was released.`
      : `The NGO can no longer collect "${what}". Reason: ${reason ?? 'not given'}. It is available to other NGOs again.`,
    data: { donationId: donation._id },
  });
  emitToUser(donation.donor, E.DONATION_RELEASED, { id: String(donation._id), noShow });

  if (noShow && ngoId) {
    await notify(ngoId, {
      type: T.DONATION_RELEASED,
      title: 'Your claim was released',
      message: `You did not confirm the pickup of "${what}" before the pickup window ended, so it was released.`,
      data: { donationId: donation._id },
    });
  }

  const now = new Date();
  const stillCollectable =
    donation.status === DONATION_STATUS.AVAILABLE &&
    donation.bestBefore > now &&
    donation.pickupWindow?.end > now;
  if (!stillCollectable) return;

  const ngos = await findNearbyNgoIds(donation);
  for (const ngo of ngos) {
    if (ngo.id !== String(ngoId)) {
      emitToUser(ngo.id, E.DONATION_NEW, toPublicDonationPayload(donation, ngo.distanceKm));
    }
  }
});

/** The NGO entered the right OTP. Tell the donor. */
export const pickedUp = safely('pickedUp', async (donation) => {
  await notify(donation.donor, {
    type: T.DONATION_PICKED_UP,
    title: 'Food picked up',
    message: `"${summary(donation)}" was picked up by the NGO.`,
    data: { donationId: donation._id },
  });
  emitToUser(donation.donor, E.DONATION_PICKED_UP, {
    id: String(donation._id),
    pickedUpAt: donation.pickedUpAt,
  });
});

/**
 * The NGO recorded that the food was served (call after the distribute transaction commits).
 * 1) Counts the impact: recordImpact() is idempotent, so this is a no-op when the distribute
 *    transaction already recorded it, and a safety net when it did not.
 * 2) Thanks the donor (in-app, live, email) with people served and meals saved.
 * Resolves false if the donor's notification could not be saved. Never throws.
 */
export const distributed = safely('distributed', async (donation) => {
  await recordImpact(donation);
  const people = donation.beneficiariesCount;
  const meals = donation.totalServings ?? 0;
  const served = people ? ` to ${people} ${people === 1 ? 'person' : 'people'}` : '';
  const saved = await notify(
    donation.donor,
    {
      type: T.DONATION_DISTRIBUTED,
      title: 'Your food reached people in need',
      message: `"${summary(donation)}" was distributed${served} — ${meals} meals saved. Thank you!`,
      data: { donationId: donation._id },
    },
    { email: true }
  );
  emitToUser(donation.donor, E.DONATION_DISTRIBUTED, {
    id: String(donation._id),
    distributedAt: donation.distributedAt,
    beneficiariesCount: people ?? null,
  });
  if (saved === 0) throw new Error('donor notification was not saved');
});

/**
 * Best-before passed while AVAILABLE (called by the expiry job after the donation is EXPIRED).
 * Tells the donor (in-app, live, email) and removes the food from nearby NGOs' feeds.
 * Resolves false if the donor's notification could not be saved.
 */
export const expired = safely('expired', async (donation) => {
  await closePendingRequests(donation._id, 'The donation expired');
  const saved = await notify(
    donation.donor,
    {
      type: T.DONATION_EXPIRED,
      title: 'Donation expired',
      message: `Your donation of ${summary(donation)} expired before pickup.`,
      data: { donationId: donation._id },
    },
    { email: true }
  );
  emitToUser(donation.donor, E.DONATION_EXPIRED, { id: String(donation._id), expiredAt: donation.expiredAt });
  const ngos = await findNearbyNgoIds(donation);
  for (const ngo of ngos) emitToUser(ngo.id, E.DONATION_REMOVED, { id: String(donation._id) });
  if (saved === 0) throw new Error('donor notification was not saved');
});

