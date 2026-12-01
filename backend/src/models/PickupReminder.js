import mongoose from 'mongoose';

// "A pickup reminder was sent for this claim" (task 13). Owner: Ketul.
// One row per claim: the unique (donation, claimedAt) index guarantees ONE reminder per claim,
// even if two job runs overlap. A new claim of the same donation has a new claimedAt, so it
// gets its own reminder. Kept outside Donation.js on purpose (Donation is Jay's model).
// Rows delete themselves after 7 days (a claim never lives that long).

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

const pickupReminderSchema = new mongoose.Schema({
  donation: { type: mongoose.Schema.Types.ObjectId, ref: 'Donation', required: true },
  ngo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  claimedAt: { type: Date, required: true },
  sentAt: { type: Date, default: Date.now },
});

pickupReminderSchema.index({ donation: 1, claimedAt: 1 }, { unique: true });
pickupReminderSchema.index({ sentAt: 1 }, { expireAfterSeconds: SEVEN_DAYS_SECONDS });

export const PickupReminder = mongoose.model('PickupReminder', pickupReminderSchema);
