// Shared enums. Keep in sync with frontend/src/constants/index.js.

export const ROLES = Object.freeze({
  USER: 'USER',
  ADMIN: 'ADMIN',
});

export const USER_TYPES = Object.freeze({
  DONOR: 'DONOR',
  NGO: 'NGO',
});

// Kind of donor (stored on the user's donorProfile).
export const DONOR_CATEGORIES = Object.freeze({
  RESTAURANT: 'RESTAURANT',
  HOTEL: 'HOTEL',
  CATERER: 'CATERER',
  EVENT: 'EVENT',
  HOUSEHOLD: 'HOUSEHOLD',
  OTHER: 'OTHER',
});

export const VERIFICATION_STATUS = Object.freeze({
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

export const DONATION_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  CLAIMED: 'CLAIMED',
  PICKED_UP: 'PICKED_UP',
  DISTRIBUTED: 'DISTRIBUTED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
});

export const FOOD_TYPES = Object.freeze({
  VEG: 'VEG',
  NON_VEG: 'NON_VEG',
  VEGAN: 'VEGAN',
});

export const FOOD_CATEGORIES = Object.freeze({
  COOKED: 'COOKED',
  RAW: 'RAW',
  PACKAGED: 'PACKAGED',
  BAKERY: 'BAKERY',
  FRUITS_VEGETABLES: 'FRUITS_VEGETABLES',
  DAIRY: 'DAIRY',
  BEVERAGES: 'BEVERAGES',
  OTHER: 'OTHER',
});

// Units for donation items (moved here so donor and NGO code can share them).
export const FOOD_UNITS = Object.freeze({
  KG: 'KG',
  G: 'G',
  LITRE: 'LITRE',
  ML: 'ML',
  PIECES: 'PIECES',
  PACKETS: 'PACKETS',
  PLATES: 'PLATES',
  BOXES: 'BOXES',
});

// Actions recorded in the claim history of a donation (written by donor and NGO flows).
export const CLAIM_ACTIONS = Object.freeze({
  CLAIMED: 'CLAIMED',
  UNCLAIMED: 'UNCLAIMED',
  NO_SHOW: 'NO_SHOW',
  PICKED_UP: 'PICKED_UP',
  DISTRIBUTED: 'DISTRIBUTED',
  CANCELLED_BY_DONOR: 'CANCELLED_BY_DONOR',
  CANCELLED_BY_ADMIN: 'CANCELLED_BY_ADMIN',
});

// Business limits for donations. The server enforces all of these.
export const DONATION_LIMITS = Object.freeze({
  MAX_PHOTOS: 3,
  MAX_OTP_ATTEMPTS: 5,
  MAX_SHELF_LIFE_HOURS: 48,
  MIN_MINUTES_BEFORE_EXPIRY: 30,
  MAX_ITEMS: 20,
  PAGE_SIZE_DEFAULT: 10,
  PAGE_SIZE_MAX: 50,
});

// Types of in-app notifications.
export const NOTIFICATION_TYPES = Object.freeze({
  DONATION_NEW: 'DONATION_NEW',
  DONATION_CLAIMED: 'DONATION_CLAIMED',
  DONATION_CANCELLED: 'DONATION_CANCELLED',
  DONATION_PICKED_UP: 'DONATION_PICKED_UP',
  DONATION_EXPIRED: 'DONATION_EXPIRED',
  DONATION_DISTRIBUTED: 'DONATION_DISTRIBUTED',
  DONATION_RELEASED: 'DONATION_RELEASED', // claim given back by the NGO or ended by a no-show
  VERIFICATION_UPDATED: 'VERIFICATION_UPDATED',
  GENERAL: 'GENERAL',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  ACCOUNT_RESTORED: 'ACCOUNT_RESTORED',
  REPORT_NEW: 'REPORT_NEW',
  REPORT_UPDATED: 'REPORT_UPDATED',
  PICKUP_REMINDER: 'PICKUP_REMINDER',
  MONTHLY_IMPACT: 'MONTHLY_IMPACT',
  CLAIM_REQUEST_NEW: 'CLAIM_REQUEST_NEW', // an NGO asks for part of a donation (to the donor)
  CLAIM_REQUEST_ANSWERED: 'CLAIM_REQUEST_ANSWERED', // approved / rejected / expired (to the NGO)
});

// Socket.io event names (server -> client only).
export const SOCKET_EVENTS = Object.freeze({
  DONATION_NEW: 'donation:new',
  DONATION_REMOVED: 'donation:removed',
  DONATION_CLAIMED: 'donation:claimed',
  DONATION_CANCELLED: 'donation:cancelled',
  DONATION_PICKED_UP: 'donation:pickedUp',
  DONATION_EXPIRED: 'donation:expired',
  DONATION_DISTRIBUTED: 'donation:distributed',
  DONATION_RELEASED: 'donation:released',
  NOTIFICATION_NEW: 'notification:new',
  VERIFICATION_UPDATED: 'verification:updated',
  REPORT_NEW: 'report:new',
  DONATION_EXPIRING_SOON: 'donation:expiringSoon',
  CLAIM_REQUEST_NEW: 'claimRequest:new', // to the donor
  CLAIM_REQUEST_UPDATED: 'claimRequest:updated', // to the NGO (and the donor's open page)
});

// Partial claims: an NGO asks for part of a donation, the donor approves (or it is auto-approved).
export const CLAIM_REQUEST_STATUS = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  WITHDRAWN: 'WITHDRAWN',
});

export const CLAIM_REQUEST_LIMITS = Object.freeze({
  EXPIRES_MINUTES: 20, // an unanswered request expires (or earlier, when the pickup window ends)
});

// Business limits for NGOs. The server enforces all of these.
export const NGO_LIMITS = Object.freeze({
  MAX_ACTIVE_CLAIMS: 5, // CLAIMED (not yet picked up) donations one NGO may hold at a time
  MAX_DOCUMENTS: 5, // verification documents per NGO
  MAX_DOCUMENT_MB: 10,
  MAX_STRIKES: 3, // no-shows before an NGO is suspended automatically
  NO_SHOW_GRACE_MINUTES: 30, // after the pickup window ends, wait this long before releasing a claim
});

// Verification documents an NGO can upload (key -> label shown to people).
export const NGO_DOCUMENT_TYPES = Object.freeze({
  REGISTRATION_CERTIFICATE: 'REGISTRATION_CERTIFICATE',
  TAX_EXEMPTION_12A_80G: 'TAX_EXEMPTION_12A_80G',
  PAN_CARD: 'PAN_CARD',
  FCRA_CERTIFICATE: 'FCRA_CERTIFICATE',
  OTHER: 'OTHER',
});

export const NGO_DOCUMENT_LABELS = Object.freeze({
  REGISTRATION_CERTIFICATE: 'Registration certificate',
  TAX_EXEMPTION_12A_80G: '12A / 80G tax exemption',
  PAN_CARD: 'PAN card',
  FCRA_CERTIFICATE: 'FCRA certificate',
  OTHER: 'Other document',
});

// Levels at which impact is counted.
export const IMPACT_SCOPES = Object.freeze({
  GLOBAL: 'GLOBAL',
  USER: 'USER',
  CITY: 'CITY',
});

// Configurable ESTIMATES used to turn saved food into impact numbers. Not exact science:
// CO2_KG_PER_KG_FOOD = kg of CO2-equivalent avoided per kg of food not wasted (typical
// published food-waste estimates are ~2-3.5). Change here; run `npm run dev:rebuild-impact`
// to recompute stored totals with a new value.
export const IMPACT_FACTORS = Object.freeze({
  CO2_KG_PER_KG_FOOD: 2.5,
});

// ---- Reports, moderation and audit (Step 0 shared foundation) ----

export const REPORT_STATUS = Object.freeze({
  OPEN: 'OPEN',
  IN_REVIEW: 'IN_REVIEW',
  RESOLVED: 'RESOLVED',
  DISMISSED: 'DISMISSED',
});

export const REPORT_TARGET_TYPES = Object.freeze({
  DONATION: 'DONATION',
  USER: 'USER',
});

export const REPORT_REASONS = Object.freeze({
  SPOILED_FOOD: 'SPOILED_FOOD',
  UNSAFE_FOOD: 'UNSAFE_FOOD',
  FAKE_POST: 'FAKE_POST',
  NO_SHOW: 'NO_SHOW',
  MISBEHAVIOUR: 'MISBEHAVIOUR',
  OTHER: 'OTHER',
});

// Admin actions written to the audit log.
export const AUDIT_ACTIONS = Object.freeze({
  NGO_VERIFIED: 'NGO_VERIFIED',
  NGO_REJECTED: 'NGO_REJECTED',
  USER_SUSPENDED: 'USER_SUSPENDED',
  USER_RESTORED: 'USER_RESTORED',
  REPORT_RESOLVED: 'REPORT_RESOLVED',
  REPORT_DISMISSED: 'REPORT_DISMISSED',
  DONATION_CANCELLED_BY_ADMIN: 'DONATION_CANCELLED_BY_ADMIN',
});
