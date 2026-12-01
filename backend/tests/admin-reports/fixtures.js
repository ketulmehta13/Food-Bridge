import { createUser, createDonation } from '../helpers/factories.js';
import { Report } from '../../src/models/Report.js';
import { ROLES, USER_TYPES, DONATION_STATUS as S, REPORT_STATUS } from '../../src/constants/index.js';

// Shared setup for the admin reports tests: people, a claimed donation and report factories.

export const DESCRIPTION = 'They promised to come at 1 pm and never arrived.';

/** Admins, a donor, a claiming NGO and bystanders, plus one donation the NGO claimed. */
export const createCast = async () => {
  const [admin, admin2, suspendedAdmin, donor, ngo, otherDonor] = await Promise.all([
    createUser(ROLES.ADMIN),
    createUser(ROLES.ADMIN),
    createUser(ROLES.ADMIN, { isActive: false }),
    createUser(USER_TYPES.DONOR, { phone: '9400000001', donorProfile: { donorCategory: 'RESTAURANT', businessName: 'Spice Hub' } }),
    createUser(USER_TYPES.NGO, { phone: '9400000002' }),
    createUser(USER_TYPES.DONOR),
  ]);
  const donation = await createDonation(donor, {
    status: S.CLAIMED,
    claimedBy: ngo._id,
    claimedAt: new Date(),
    items: [{ name: 'Veg pulao', quantity: 4, unit: 'KG' }, { name: 'Raita', quantity: 2, unit: 'KG' }],
  });
  return { admin, admin2, suspendedAdmin, donor, ngo, otherDonor, donation };
};

/** Donor reports the NGO that claimed the donation (USER report). */
export const userReport = (c, overrides = {}) =>
  Report.create({
    reporter: c.donor._id,
    reporterType: USER_TYPES.DONOR,
    targetType: 'USER',
    targetId: c.ngo._id,
    donation: c.donation._id,
    targetUser: c.ngo._id,
    reason: 'NO_SHOW',
    description: DESCRIPTION,
    status: REPORT_STATUS.OPEN,
    ...overrides,
  });

/** NGO reports the donation (DONATION report): the action target is the donor. */
export const donationReport = (c, overrides = {}) =>
  Report.create({
    reporter: c.ngo._id,
    reporterType: USER_TYPES.NGO,
    targetType: 'DONATION',
    targetId: c.donation._id,
    donation: c.donation._id,
    targetUser: c.donor._id,
    reason: 'SPOILED_FOOD',
    description: 'The rice smelled sour when we opened the box.',
    status: REPORT_STATUS.OPEN,
    ...overrides,
  });
