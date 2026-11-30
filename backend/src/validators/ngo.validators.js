import { z } from 'zod';
import { paginationFields, paginationQuery, trimmedString, pickupOtpSchema, objectId } from './common.validators.js';
import { FOOD_TYPES, FOOD_CATEGORIES, DONATION_STATUS, NGO_DOCUMENT_TYPES } from '../constants/index.js';

// Zod schemas for /api/ngo/*. Owner: Ketul.

// ---------------------------------------------------------------------------
// Profile
// PATCH rules: a field that is left out is not changed. For optional fields,
// sending null clears the stored value. Unknown fields are rejected (strict).
// ---------------------------------------------------------------------------

// Optional text field: a string to set it, null to clear it.
const clearable = (max) => trimmedString(max).nullable().optional();

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, 'Invalid phone number');

export const updateNgoProfileBody = z
  .strictObject({
    name: trimmedString(100, { min: 2 }).optional(),
    phone: phone.optional(), // NGOs must keep a phone number, so it can't be cleared
    address: z
      .strictObject({
        line1: clearable(200),
        city: clearable(100),
        state: clearable(100),
        pincode: z
          .string()
          .trim()
          .regex(/^[0-9]{6}$/, 'Pincode must be 6 digits')
          .nullable()
          .optional(),
      })
      .optional(),
    // Real JSON numbers only (no string coercion): an empty "" must not silently become 0.
    location: z
      .strictObject({
        lat: z.number('Latitude must be a number').min(-90).max(90),
        lng: z.number('Longitude must be a number').min(-180).max(180),
      })
      .optional(),
    ngoProfile: z
      .strictObject({
        orgName: trimmedString(150, { min: 2 }).optional(),
        registrationNumber: trimmedString(50, { min: 2 }).optional(),
        contactPerson: clearable(100),
        serviceRadiusKm: z.coerce.number().min(1).max(100).optional(),
        capacityMealsPerDay: z.coerce.number().int().min(0).max(100000).nullable().optional(),
      })
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });

// ---------------------------------------------------------------------------
// Browse nearby donations
// ---------------------------------------------------------------------------

// A number from the query string. Empty "?lat=" is an error (it must not become 0).
const queryNumber = (min, max) =>
  z.string().trim().min(1, 'Required').pipe(z.coerce.number().min(min).max(max));

/** Sort options for the nearby feed. */
export const NEARBY_SORTS = Object.freeze(['distance', 'bestBefore', '-createdAt']);

/**
 * Query of GET /api/ngo/donations/nearby.
 * lat/lng are optional (default: the NGO's saved location) but must be sent together.
 * radiusKm defaults to the NGO's serviceRadiusKm. Unknown keys -> 400.
 */
export const nearbyDonationsQuery = z
  .strictObject({
    ...paginationFields,
    lat: queryNumber(-90, 90).optional(),
    lng: queryNumber(-180, 180).optional(),
    radiusKm: queryNumber(1, 100).optional(),
    foodType: z.enum(Object.values(FOOD_TYPES)).optional(),
    category: z.enum(Object.values(FOOD_CATEGORIES)).optional(),
    sort: z.enum(NEARBY_SORTS).default('distance'),
  })
  .refine((q) => (q.lat === undefined) === (q.lng === undefined), {
    path: ['lat'],
    message: 'Send both lat and lng, or neither',
  });

// ---------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------

/** Body of POST /api/ngo/donations/:id/release. The reason is optional. */
export const releaseClaimBody = z.strictObject({
  reason: trimmedString(300, { min: 5 }).optional(),
});

/** Statuses a claimed donation can have (donor-cancelled claims keep claimedBy). */
export const MY_CLAIM_STATUSES = Object.freeze([
  DONATION_STATUS.CLAIMED,
  DONATION_STATUS.PICKED_UP,
  DONATION_STATUS.DISTRIBUTED,
  DONATION_STATUS.CANCELLED,
  DONATION_STATUS.EXPIRED,
]);

/** Query of GET /api/ngo/claims. Newest claim first. Unknown keys -> 400. */
export const myClaimsQuery = paginationQuery.extend({
  status: z.enum(MY_CLAIM_STATUSES).optional(),
});

/** Body of POST /api/ngo/donations/:id/pickup: the 6-digit code from the donor. */
export const confirmPickupBody = z.strictObject({ otp: pickupOtpSchema });

// ---------------------------------------------------------------------------
// Distribution
// ---------------------------------------------------------------------------

/** Body of POST /api/ngo/donations/:id/distribute. */
export const distributeBody = z.strictObject({
  beneficiariesCount: z
    .number('Enter how many people were fed')
    .int('Must be a whole number')
    .min(1, 'At least 1 person')
    .max(100000),
  // Optional; an empty string counts as "not given".
  note: trimmedString(500, { min: 0 })
    .optional()
    .transform((value) => value || undefined),
});

// ---------------------------------------------------------------------------
// Verification documents
// ---------------------------------------------------------------------------

/** Query of POST /api/ngo/documents?type=...: which document this is. */
export const uploadDocumentQuery = z.strictObject({
  type: z.enum(Object.values(NGO_DOCUMENT_TYPES)),
});

/** Params of DELETE /api/ngo/documents/:documentId. */
export const documentParams = z.strictObject({ documentId: objectId });
