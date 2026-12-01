// Donor profile form <-> PATCH /api/users/me body, with the server's rules mirrored for
// instant feedback (backend/src/validators/user.validators.js stays the authority).
//
// Server rules: a field left out is not changed; null clears an optional field. Name and
// donor category can't be cleared; location can be changed but not removed.

const ADDRESS_KEYS = ['line1', 'city', 'state', 'pincode'];
const MAX = { name: 100, businessName: 150, line1: 200, city: 100, state: 100 };
const PHONE = /^\+?[0-9]{10,15}$/;
const PINCODE = /^[0-9]{6}$/;

/** The user from the API -> flat form values (all strings). */
export const userToForm = (user) => ({
  name: user.name ?? '',
  phone: user.phone ?? '',
  businessName: user.donorProfile?.businessName ?? '',
  donorCategory: user.donorProfile?.donorCategory ?? '',
  line1: user.address?.line1 ?? '',
  city: user.address?.city ?? '',
  state: user.address?.state ?? '',
  pincode: user.address?.pincode ?? '',
  lat: user.location?.coordinates ? String(user.location.coordinates[1]) : '',
  lng: user.location?.coordinates ? String(user.location.coordinates[0]) : '',
});

const changed = (form, initial, key) => String(form[key]).trim() !== String(initial[key]).trim();
const textOrNull = (value) => String(value).trim() || null;

/**
 * Only the fields that changed, shaped for PATCH /api/users/me.
 * Emptied optional fields become null (= clear). Location is sent whole, as numbers.
 * @returns {object} {} when nothing changed
 */
export const buildProfileChanges = (form, initial) => {
  const body = {};
  if (changed(form, initial, 'name')) body.name = form.name.trim();
  if (changed(form, initial, 'phone')) body.phone = textOrNull(form.phone);

  const donorProfile = {};
  if (changed(form, initial, 'businessName')) donorProfile.businessName = textOrNull(form.businessName);
  if (changed(form, initial, 'donorCategory')) donorProfile.donorCategory = form.donorCategory;
  if (Object.keys(donorProfile).length) body.donorProfile = donorProfile;

  const address = {};
  for (const key of ADDRESS_KEYS) if (changed(form, initial, key)) address[key] = textOrNull(form[key]);
  if (Object.keys(address).length) body.address = address;

  const lat = form.lat.trim();
  const lng = form.lng.trim();
  if ((changed(form, initial, 'lat') || changed(form, initial, 'lng')) && lat && lng) {
    body.location = { lat: Number(lat), lng: Number(lng) };
  }
  return body;
};

/**
 * Client-side checks with the server's field paths, so client and server messages appear
 * under the same input. Only checks what the server would reject.
 * @returns {Record<string, string>} empty when the form looks valid
 */
export const validateProfileForm = (form, initial) => {
  const errors = {};
  const name = form.name.trim();
  if (name.length < 2) errors.name = 'Enter your name (at least 2 characters).';
  else if (name.length > MAX.name) errors.name = `At most ${MAX.name} characters.`;

  if (form.phone.trim() && !PHONE.test(form.phone.trim())) {
    errors.phone = 'Enter 10–15 digits, optionally starting with +.';
  }
  if (form.businessName.trim().length > MAX.businessName) {
    errors['donorProfile.businessName'] = `At most ${MAX.businessName} characters.`;
  }
  if (!form.donorCategory) errors['donorProfile.donorCategory'] = 'Choose a category.';

  for (const key of ['line1', 'city', 'state']) {
    if (form[key].trim().length > MAX[key]) errors[`address.${key}`] = `At most ${MAX[key]} characters.`;
  }
  if (form.pincode.trim() && !PINCODE.test(form.pincode.trim())) {
    errors['address.pincode'] = 'Pincode must be exactly 6 digits.';
  }

  const lat = form.lat.trim();
  const lng = form.lng.trim();
  const hadLocation = Boolean(initial.lat && initial.lng);
  if (!lat && !lng) {
    if (hadLocation) errors.location = 'A saved location can be changed but not removed. Enter new coordinates or keep the old ones.';
  } else if (!lat || !lng) {
    errors.location = 'Enter both latitude and longitude.';
  } else if (Number.isNaN(Number(lat)) || Number(lat) < -90 || Number(lat) > 90) {
    errors.location = 'Latitude must be a number between -90 and 90.';
  } else if (Number.isNaN(Number(lng)) || Number(lng) < -180 || Number(lng) > 180) {
    errors.location = 'Longitude must be a number between -180 and 180.';
  }
  return errors;
};
