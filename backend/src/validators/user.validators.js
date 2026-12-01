import { z } from 'zod';
import { trimmedString } from './common.validators.js';
import { DONOR_CATEGORIES } from '../constants/index.js';

// Zod schemas for /api/users/*. Owner: Ketul.
//
// PATCH rules: a field that is left out is not changed; for optional fields, null clears the
// stored value. Unknown fields are rejected (strict), so email, password, role, userType,
// verificationStatus, isActive, strikes ... can never be changed here.

// Optional text field: a string to set it, null to clear it.
const clearable = (max) => trimmedString(max).nullable().optional();

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, 'Invalid phone number');

/** Body of PATCH /api/users/me (shared fields + donor profile fields). */
export const updateMeBody = z
  .strictObject({
    name: trimmedString(100, { min: 2 }).optional(),
    phone: phone.nullable().optional(), // null clears it (not allowed for NGOs, checked in the service)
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
    // Donors only (checked in the service).
    donorProfile: z
      .strictObject({
        businessName: clearable(150),
        donorCategory: z.enum(Object.values(DONOR_CATEGORIES)).optional(),
      })
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });
