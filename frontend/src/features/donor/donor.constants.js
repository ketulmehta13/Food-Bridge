import { DONATION_STATUS } from '@/constants/index.js';

// Donor-only UI constants. Shared enums come from '@/constants/index.js'.

/** The four food-safety confirmations required to post (key, label, short explanation). */
export const SAFETY_CHECKS = Object.freeze([
  ['preparedHygienically', 'Prepared hygienically', 'Clean kitchen, clean hands and utensils.'],
  ['storedAtSafeTemperature', 'Stored at a safe temperature', 'Hot food kept hot, cold food kept cold.'],
  ['packedAndCovered', 'Packed and covered', 'Sealed or covered so nothing can get in.'],
  ['notSpoiled', 'Not spoiled', 'No bad smell, colour or taste. Safe to eat today.'],
]);

/**
 * Tabs on "My donations". The API filters by ONE status, so each tab maps to one value.
 * PICKED_UP has its own tab so no donation is hidden outside "All".
 */
export const DONATION_TABS = Object.freeze([
  { key: 'all', label: 'All', status: '' },
  { key: 'active', label: 'Active', status: DONATION_STATUS.AVAILABLE },
  { key: 'claimed', label: 'Claimed', status: DONATION_STATUS.CLAIMED },
  { key: 'picked-up', label: 'Picked up', status: DONATION_STATUS.PICKED_UP },
  { key: 'completed', label: 'Completed', status: DONATION_STATUS.DISTRIBUTED },
  { key: 'expired', label: 'Expired', status: DONATION_STATUS.EXPIRED },
  { key: 'cancelled', label: 'Cancelled', status: DONATION_STATUS.CANCELLED },
]);

/** Only AVAILABLE and CLAIMED donations can still be cancelled. */
export const CANCELLABLE = new Set([DONATION_STATUS.AVAILABLE, DONATION_STATUS.CLAIMED]);

/** Reason length the server accepts when cancelling. */
export const CANCEL_REASON = Object.freeze({ MIN: 5, MAX: 300 });
