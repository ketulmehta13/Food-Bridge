import { FOOD_TYPES, FOOD_CATEGORIES, FOOD_UNITS, DONATION_LIMITS } from '@/constants/index.js';
import { SAFETY_CHECKS } from '../donor.constants.js';
import {
  fromLocalInput,
  localInputToMs,
  roundDownMinutes,
  roundUpMinutes,
  toLocalInput,
} from './datetime.js';

// Converters between the donation form state (strings, local times) and API bodies,
// plus client-side checks that mirror the server's rules for instant feedback.
// The server re-checks everything with its own clock and stays the authority.

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const CLOCK_SKEW_MS = 2 * MINUTE_MS;

export const emptyItem = () => ({ name: '', quantity: '', unit: FOOD_UNITS.KG });

/**
 * A fresh form with sensible times: prepared now, pickup from the next quarter hour
 * (at least 30 min away) for 2 hours, best before 1 hour after pickup ends.
 * Address and location come from the donor's profile when present.
 * @param {object|null} user the logged-in user (useAuth)
 */
export const defaultForm = (user, now = Date.now()) => {
  const pickupStart = roundUpMinutes(now + 30 * MINUTE_MS, 15);
  const pickupEnd = pickupStart + 2 * HOUR_MS;
  const coords = user?.location?.coordinates;
  return {
    items: [emptyItem()],
    totalServings: '',
    estimatedWeightKg: '',
    foodType: FOOD_TYPES.VEG,
    category: FOOD_CATEGORIES.COOKED,
    preparedAt: toLocalInput(roundDownMinutes(now, 5)),
    pickupStart: toLocalInput(pickupStart),
    pickupEnd: toLocalInput(pickupEnd),
    bestBefore: toLocalInput(pickupEnd + HOUR_MS),
    lat: coords ? String(coords[1]) : '',
    lng: coords ? String(coords[0]) : '',
    line1: user?.address?.line1 ?? '',
    city: user?.address?.city ?? '',
    state: user?.address?.state ?? '',
    pincode: user?.address?.pincode ?? '',
    contactPhone: '',
    safetyChecklist: Object.fromEntries(SAFETY_CHECKS.map(([key]) => [key, false])),
    allergenInfo: '',
    notes: '',
    autoApprovePartial: false,
  };
};

/** Form state from a donation returned by the API (for editing). */
export const donationToForm = (d) => ({
  items: d.items.map((i) => ({ name: i.name, quantity: String(i.quantity), unit: i.unit })),
  totalServings: String(d.totalServings),
  estimatedWeightKg: String(d.estimatedWeightKg),
  foodType: d.foodType,
  category: d.category,
  preparedAt: toLocalInput(d.preparedAt),
  pickupStart: toLocalInput(d.pickupWindow.start),
  pickupEnd: toLocalInput(d.pickupWindow.end),
  bestBefore: toLocalInput(d.bestBefore),
  lat: String(d.location.coordinates[1]),
  lng: String(d.location.coordinates[0]),
  line1: d.address?.line1 ?? '',
  city: d.address?.city ?? '',
  state: d.address?.state ?? '',
  pincode: d.address?.pincode ?? '',
  contactPhone: d.contactPhone ?? '',
  safetyChecklist: d.safetyChecklist,
  allergenInfo: d.allergenInfo ?? '',
  notes: d.notes ?? '',
  autoApprovePartial: Boolean(d.autoApprovePartial),
});

// Numbers are sent as numbers (the API rejects numeric strings).
const toNumber = (v) => (String(v).trim() === '' ? '' : Number(v));

/**
 * API body from form state.
 * - create: empty optional fields are left out.
 * - edit (forEdit: true): no safetyChecklist; empty notes/allergenInfo are sent as "" (= clear).
 */
export const buildBody = (f, { forEdit = false } = {}) => ({
  items: f.items.map((i) => ({ name: i.name.trim(), quantity: toNumber(i.quantity), unit: i.unit })),
  totalServings: toNumber(f.totalServings),
  estimatedWeightKg: toNumber(f.estimatedWeightKg),
  foodType: f.foodType,
  category: f.category,
  preparedAt: fromLocalInput(f.preparedAt),
  bestBefore: fromLocalInput(f.bestBefore),
  pickupWindow: { start: fromLocalInput(f.pickupStart), end: fromLocalInput(f.pickupEnd) },
  location: { lat: toNumber(f.lat), lng: toNumber(f.lng) },
  address: { line1: f.line1.trim(), city: f.city.trim(), state: f.state.trim(), pincode: f.pincode.trim() },
  ...(f.contactPhone.trim() && { contactPhone: f.contactPhone.trim() }),
  ...(!forEdit && { safetyChecklist: f.safetyChecklist }),
  ...((forEdit || f.allergenInfo.trim()) && { allergenInfo: f.allergenInfo.trim() }),
  ...((forEdit || f.notes.trim()) && { notes: f.notes.trim() }),
  autoApprovePartial: Boolean(f.autoApprovePartial),
});

/** Only the top-level fields of `next` that differ from `initial` (nested objects compared whole). */
export const changedFields = (initial, next) =>
  Object.fromEntries(
    Object.entries(next).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(initial[key]))
  );

const isPositive = (v) => String(v).trim() !== '' && Number(v) > 0;

/**
 * Client-side checks with the same field paths as the server's errors[],
 * so both kinds of message appear under the same input.
 * @returns {Record<string, string>} empty when the form looks valid
 */
export const validateDonationForm = (f, { forEdit = false, now = Date.now() } = {}) => {
  const errors = {};
  const add = (field, message) => {
    if (!errors[field]) errors[field] = message;
  };

  // What
  if (f.items.length < 1) add('items', 'Add at least one item.');
  if (f.items.length > DONATION_LIMITS.MAX_ITEMS) add('items', `At most ${DONATION_LIMITS.MAX_ITEMS} items.`);
  f.items.forEach((item, i) => {
    if (!item.name.trim()) add(`items.${i}.name`, 'Enter the food name.');
    if (!isPositive(item.quantity)) add(`items.${i}.quantity`, 'Enter a quantity above 0.');
  });
  if (!Number.isInteger(Number(f.totalServings)) || Number(f.totalServings) < 1) {
    add('totalServings', 'Enter a whole number of servings (1 or more).');
  }
  if (!isPositive(f.estimatedWeightKg)) add('estimatedWeightKg', 'Enter the approximate weight in kg.');

  // When (same rules as the server, server clock wins)
  const prepared = localInputToMs(f.preparedAt);
  const best = localInputToMs(f.bestBefore);
  const start = localInputToMs(f.pickupStart);
  const end = localInputToMs(f.pickupEnd);
  if (Number.isNaN(prepared)) add('preparedAt', 'Enter when the food was prepared.');
  else if (prepared > now + CLOCK_SKEW_MS) add('preparedAt', 'Prepared time cannot be in the future.');
  if (Number.isNaN(best)) add('bestBefore', 'Enter the best-before time.');
  else if (best <= now + DONATION_LIMITS.MIN_MINUTES_BEFORE_EXPIRY * MINUTE_MS) {
    add('bestBefore', `Best-before must be more than ${DONATION_LIMITS.MIN_MINUTES_BEFORE_EXPIRY} minutes from now.`);
  } else if (!Number.isNaN(prepared) && best <= prepared) {
    add('bestBefore', 'Best-before must be after the prepared time.');
  } else if (!Number.isNaN(prepared) && best - prepared > DONATION_LIMITS.MAX_SHELF_LIFE_HOURS * HOUR_MS) {
    add('bestBefore', `Best-before must be within ${DONATION_LIMITS.MAX_SHELF_LIFE_HOURS} hours of preparation.`);
  }
  if (Number.isNaN(start)) add('pickupWindow.start', 'Enter when pickup can start.');
  if (Number.isNaN(end)) add('pickupWindow.end', 'Enter when pickup must end.');
  if (!Number.isNaN(start) && !Number.isNaN(end) && start >= end) {
    add('pickupWindow.start', 'Pickup must start before it ends.');
  }
  if (!Number.isNaN(end)) {
    if (end <= now) add('pickupWindow.end', 'Pickup end must be in the future.');
    else if (!Number.isNaN(best) && end > best) add('pickupWindow.end', 'Pickup must end by the best-before time.');
  }

  // Where
  const lat = Number(f.lat);
  const lng = Number(f.lng);
  if (String(f.lat).trim() === '' || Number.isNaN(lat) || lat < -90 || lat > 90) {
    add('location.lat', 'Enter a latitude between -90 and 90, or use your current location.');
  }
  if (String(f.lng).trim() === '' || Number.isNaN(lng) || lng < -180 || lng > 180) {
    add('location.lng', 'Enter a longitude between -180 and 180.');
  }
  if (f.line1.trim().length < 5) add('address.line1', 'Enter the street address (at least 5 characters).');
  if (f.city.trim().length < 2) add('address.city', 'Enter the city.');
  if (f.state.trim().length < 2) add('address.state', 'Enter the state.');
  if (!/^\d{6}$/.test(f.pincode.trim())) add('address.pincode', 'Pincode must be exactly 6 digits.');
  if (f.contactPhone.trim() && !/^\+?[0-9]{10,15}$/.test(f.contactPhone.trim())) {
    add('contactPhone', 'Enter 10–15 digits, optionally starting with +.');
  }

  // Safety (create only; it cannot be edited later)
  if (!forEdit) {
    for (const [key] of SAFETY_CHECKS) {
      if (!f.safetyChecklist[key]) add(`safetyChecklist.${key}`, 'Please confirm this.');
    }
  }
  return errors;
};
