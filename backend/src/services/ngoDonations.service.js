import mongoose from 'mongoose';
import { Donation, toPublicPhoto } from '../models/Donation.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { toPoint, distanceKm, approxDistanceKm } from '../utils/geo.js';
import { DONATION_STATUS } from '../constants/index.js';
import { getOtpStatus } from './pickupOtp.service.js';

// NGO side of donations: browse nearby food and view one donation. Owner: Ketul.
// Functions take plain arguments (never req/res), like the donor services.
//
// PRIVACY RULE: until an NGO has claimed a donation it sees the city and the distance,
// but NOT the exact location, street address or phone. Those are only returned to the
// NGO that claimed it.

const DEFAULT_RADIUS_KM = 10;
/** Decimals kept in approxLocation: 2 = about 1.1 km north-south, about 1 km east-west in India. */
const APPROX_DECIMALS = 2;

/** Sort orders for the nearby feed (_id = stable tiebreak for pagination). */
const SORTS = Object.freeze({
  distance: { distanceMeters: 1, _id: 1 },
  bestBefore: { bestBefore: 1, _id: 1 },
  '-createdAt': { createdAt: -1, _id: -1 },
});

/** Fields shown on each card in the nearby list (no exact address / location / phone; approximate point only). */
const LIST_PROJECTION = {
  items: 1,
  totalServings: 1,
  estimatedWeightKg: 1,
  foodType: 1,
  category: 1,
  bestBefore: 1,
  pickupWindow: 1,
  'address.city': 1,
  createdAt: 1,
  coverPhoto: { $ifNull: [{ $arrayElemAt: ['$photos', 0] }, null] },
  distanceKm: { $round: [{ $divide: ['$distanceMeters', 1000] }, 1] },
  // For the map (task 12): the point rounded to 2 decimals (a grid of about 1 km), computed in
  // the database, so the exact pickup point never leaves the server before a claim.
  approxLocation: {
    lat: { $round: [{ $arrayElemAt: ['$location.coordinates', 1] }, APPROX_DECIMALS] },
    lng: { $round: [{ $arrayElemAt: ['$location.coordinates', 0] }, APPROX_DECIMALS] },
  },
};

/** Filter for food an NGO can still claim: available, not past best-before or pickup end. */
const stillClaimable = (now) => ({
  status: DONATION_STATUS.AVAILABLE,
  bestBefore: { $gt: now },
  'pickupWindow.end': { $gt: now },
});

const isClaimable = (donation, now) =>
  donation.status === DONATION_STATUS.AVAILABLE &&
  donation.bestBefore > now &&
  donation.pickupWindow?.end > now;

const loadNgo = async (ngoId) => {
  const ngo = await User.findById(ngoId).select('location ngoProfile.serviceRadiusKm').lean();
  if (!ngo) throw ApiError.unauthorized('User no longer exists');
  return ngo;
};

/**
 * Claimable donations near a point, closest first by default.
 * The point defaults to the NGO's saved location, the radius to its service radius.
 *
 * @param {string} ngoId
 * @param {{ page, limit, lat?, lng?, radiusKm?, foodType?, category?, sort }} query validated query
 * @returns {Promise<{ items: object[], pagination: object, search: object }>}
 */
export const listNearbyDonations = async (ngoId, query) => {
  const { page, limit, lat, lng, radiusKm, foodType, category, sort } = query;
  const ngo = await loadNgo(ngoId);

  const usingSavedLocation = lat === undefined;
  const center = usingSavedLocation ? ngo.location : toPoint(lat, lng);
  if (!center?.coordinates) {
    throw ApiError.badRequest('Add your location in your profile, or send lat and lng');
  }
  const radius = radiusKm ?? ngo.ngoProfile?.serviceRadiusKm ?? DEFAULT_RADIUS_KM;

  const filter = stillClaimable(new Date());
  if (foodType) filter.foodType = foodType;
  if (category) filter.category = category;

  const [result] = await Donation.aggregate([
    // $geoNear must be the first stage: finds donations within the radius and
    // adds distanceMeters to each one (uses the location 2dsphere index).
    {
      $geoNear: {
        near: center,
        key: 'location',
        distanceField: 'distanceMeters',
        maxDistance: radius * 1000,
        spherical: true,
        query: filter,
      },
    },
    { $sort: SORTS[sort] },
    {
      $facet: {
        items: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: LIST_PROJECTION }],
        total: [{ $count: 'count' }],
      },
    },
  ]);

  const total = result.total[0]?.count ?? 0;
  return {
    // Photos leave the server as { _id, url } only (never the storage publicId), and the
    // distance is approximate (these are all unclaimed); sorting used the exact distance.
    items: result.items.map((d) => ({
      ...d,
      distanceKm: approxDistanceKm(d.distanceKm),
      coverPhoto: d.coverPhoto ? toPublicPhoto(d.coverPhoto) : null,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    search: {
      radiusKm: radius,
      usingSavedLocation,
      center: { lat: center.coordinates[1], lng: center.coordinates[0] },
    },
  };
};

/**
 * Who cancelled a donation, as shown to the NGO: 'FOODBRIDGE' (an admin removed it) or 'DONOR'.
 * null when it is not cancelled. Never the admin's identity.
 */
export const cancelledBy = (donation) => {
  if (donation.status !== DONATION_STATUS.CANCELLED) return null;
  return donation.cancelledByAdmin ? 'FOODBRIDGE' : 'DONOR';
};

/**
 * One donation as seen by an NGO.
 * - Still claimable: public details (city + distance, no exact address/phone).
 * - Claimed by THIS NGO (any later status): also the exact address, location and phone.
 * - Anything else (claimed by another NGO, expired, cancelled, missing): 404.
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @returns {Promise<{ donation: object }>}
 */
export const getDonationForNgo = async (ngoId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw ApiError.notFound('Donation not found');

  const [ngo, donation] = await Promise.all([
    loadNgo(ngoId),
    // +cancelledByAdmin only to tell WHO cancelled (FoodBridge or the donor); the admin's id never leaves.
    Donation.findById(donationId).select('+cancelledByAdmin').populate('donor', 'name donorProfile').lean(),
  ]);
  if (!donation) throw ApiError.notFound('Donation not found');

  const claimedByMe = donation.claimedBy?.toString() === String(ngoId);
  if (!claimedByMe && !isClaimable(donation, new Date())) {
    throw ApiError.notFound('Donation not found or no longer available');
  }

  // Build the response from an allow-list, never by spreading the document.
  // Before claiming (agreed privacy rule, docs/donor/INTEGRATION-FOR-NGO.md §9) an NGO sees
  // only the food, timing, city, an approximate distance, allergens and the first photo.
  // Donor identity, notes, exact address/location/phone and other photos come after claiming.
  const photos = (donation.photos ?? []).map(toPublicPhoto);
  const exactKm = distanceKm(ngo.location, donation.location);
  const view = {
    _id: donation._id,
    status: donation.status,
    items: donation.items,
    totalServings: donation.totalServings,
    estimatedWeightKg: donation.estimatedWeightKg,
    foodType: donation.foodType,
    category: donation.category,
    preparedAt: donation.preparedAt,
    bestBefore: donation.bestBefore,
    pickupWindow: donation.pickupWindow,
    photos: claimedByMe ? photos : photos.slice(0, 1),
    safetyChecklist: donation.safetyChecklist,
    allergenInfo: donation.allergenInfo ?? null,
    createdAt: donation.createdAt,
    address: { city: donation.address?.city ?? null, state: donation.address?.state ?? null },
    distanceKm: claimedByMe ? exactKm : approxDistanceKm(exactKm),
    donor: { donorCategory: donation.donor?.donorProfile?.donorCategory ?? null },
    claimedByMe,
  };

  if (claimedByMe) {
    view.donor.name = donation.donor?.donorProfile?.businessName || donation.donor?.name || 'Donor';
    view.notes = donation.notes ?? null;
    view.address = donation.address;
    view.location = {
      lat: donation.location.coordinates[1],
      lng: donation.location.coordinates[0],
    };
    view.contactPhone = donation.contactPhone ?? null;
    view.claimedAt = donation.claimedAt ?? null;
    view.pickedUpAt = donation.pickedUpAt ?? null;
    view.distributedAt = donation.distributedAt ?? null;
    view.cancelledAt = donation.cancelledAt ?? null;
    view.cancelReason = donation.cancelReason ?? null;
    view.cancelledBy = cancelledBy(donation);
    view.beneficiariesCount = donation.beneficiariesCount ?? null;
    view.distributionNote = donation.distributionNote ?? null;
    view.distributionPhoto = donation.distributionPhoto?.url ? { url: donation.distributionPhoto.url } : null;
    // True once the donor has generated the pickup OTP (never the OTP itself).
    view.pickupOtpReady = donation.status === DONATION_STATUS.CLAIMED && Boolean(donation.otpGeneratedAt);
    // { generated, attemptsLeft, locked, ... } for the "enter pickup code" form.
    if (donation.status === DONATION_STATUS.CLAIMED) view.pickupOtp = getOtpStatus(donation);
  }

  return { donation: view };
};
