import { Donation } from '../models/Donation.js';
import { PickupReminder } from '../models/PickupReminder.js';
import { notify } from './notification.service.js';
import { emitToUser } from '../sockets/emitter.js';
import { DONATION_STATUS, NOTIFICATION_TYPES, SOCKET_EVENTS } from '../constants/index.js';

// Pickup reminders (task 13). Owner: Ketul. Run by the pickupReminders job every 5 minutes.
// A CLAIMED donation whose pickup window ends within REMIND_BEFORE_MINUTES gets ONE reminder
// to the claiming NGO: an in-app notification + the live donation:expiringSoon event.
// Calls notify() / emitToUser() directly (does not touch donationEvents.service.js).

export const REMIND_BEFORE_MINUTES = 30;
const MINUTE_MS = 60 * 1000;

const summary = (donation) => {
  const names = (donation.items ?? []).map((i) => i.name);
  if (names.length === 0) return 'your claimed food';
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2} more` : names.join(', ');
};

const minutesLeft = (end, now) => Math.max(0, Math.round((end.getTime() - now.getTime()) / MINUTE_MS));

/**
 * @param {object} [opts]
 * @param {Date} [opts.now=new Date()] server clock (tests pass their own)
 * @param {number} [opts.beforeMinutes=REMIND_BEFORE_MINUTES]
 * @param {number} [opts.limit=500] safety cap per run (the next run continues)
 * @returns {Promise<{ reminded: number, alreadySent: number, failed: number, durationMs: number }>}
 */
export const runPickupReminders = async ({
  now = new Date(),
  beforeMinutes = REMIND_BEFORE_MINUTES,
  limit = 500,
} = {}) => {
  const started = Date.now();
  const result = { reminded: 0, alreadySent: 0, failed: 0 };
  await PickupReminder.init(); // the unique index must exist before we rely on it (cached after the first call)

  // Window still open (end > now) and ending soon (end <= now + beforeMinutes).
  const due = await Donation.find({
    status: DONATION_STATUS.CLAIMED,
    claimedBy: { $exists: true },
    claimedAt: { $exists: true },
    'pickupWindow.end': { $gt: now, $lte: new Date(now.getTime() + beforeMinutes * MINUTE_MS) },
  })
    .sort({ 'pickupWindow.end': 1 })
    .limit(limit)
    .select('claimedBy claimedAt pickupWindow items address')
    .lean();

  for (const d of due) {
    // Claim the reminder first: the unique index makes this the "send once" guard.
    try {
      await PickupReminder.create({ donation: d._id, ngo: d.claimedBy, claimedAt: d.claimedAt, sentAt: now });
    } catch (err) {
      if (err?.code === 11000) {
        result.alreadySent += 1;
        continue;
      }
      result.failed += 1;
      console.error(`pickupReminders: could not record ${d._id}: ${err.message}`);
      continue;
    }

    const ngoId = String(d.claimedBy);
    const left = minutesLeft(new Date(d.pickupWindow.end), now);
    const what = summary(d);
    await notify(
      ngoId,
      {
        type: NOTIFICATION_TYPES.PICKUP_REMINDER,
        title: 'Pickup window ends soon',
        message: `Collect "${what}" within ${left} min${d.address?.city ? ` in ${d.address.city}` : ''}. If you cannot make it, release the claim so another NGO can collect it.`,
        data: { donationId: d._id },
      },
      { email: true }
    );
    emitToUser(ngoId, SOCKET_EVENTS.DONATION_EXPIRING_SOON, {
      id: String(d._id),
      pickupWindowEnd: d.pickupWindow.end,
      minutesLeft: left,
    });
    result.reminded += 1;
  }

  return { ...result, durationMs: Date.now() - started };
};
