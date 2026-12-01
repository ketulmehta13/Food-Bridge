import '../helpers/env.js';
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { spyEmitter } from '../helpers/spyEmitter.js';
import { Donation } from '../../src/models/Donation.js';
import { Notification } from '../../src/models/Notification.js';
import { runPickupReminders, REMIND_BEFORE_MINUTES } from '../../src/services/ngoReminders.service.js';
import { pickupRemindersJob } from '../../src/jobs/pickupReminders.job.js';
import {
  USER_TYPES,
  DONATION_STATUS as S,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../../src/constants/index.js';

const MIN = 60 * 1000;
const minutesBeforeEnd = (d, m) => new Date(d.pickupWindow.end.getTime() - m * MIN);
const reminders = (user) => Notification.find({ user: user._id, type: T.PICKUP_REMINDER }).lean();

describe('Pickup reminders (task 13)', () => {
  let donor;
  let ngo;
  let spy;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    donor = await createUser(USER_TYPES.DONOR);
    ngo = await createUser(USER_TYPES.NGO);
    spy = spyEmitter();
  });
  afterEach(() => spy.restore());

  const claimed = (by = ngo, overrides = {}) =>
    createDonation(donor, { status: S.CLAIMED, claimedBy: by._id, claimedAt: new Date(), ...overrides });

  it('the job runs the reminder service every 5 minutes', () => {
    assert.equal(pickupRemindersJob.name, 'pickupReminders');
    assert.equal(pickupRemindersJob.schedule, '*/5 * * * *');
    assert.equal(typeof pickupRemindersJob.task, 'function');
  });

  it(`window ends within ${REMIND_BEFORE_MINUTES} min: ONE notification + live event to the claiming NGO only`, async () => {
    const d = await claimed();
    const now = minutesBeforeEnd(d, 20);

    const first = await runPickupReminders({ now });
    assert.equal(first.reminded, 1);
    const second = await runPickupReminders({ now: new Date(now.getTime() + 5 * MIN) }); // next job run
    assert.equal(second.reminded, 0);
    assert.equal(second.alreadySent, 1);

    const notes = await reminders(ngo);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, 'Pickup window ends soon');
    assert.match(notes[0].message, /within 20 min/);
    assert.equal(String(notes[0].data.donationId), d.id);
    assert.equal((await reminders(donor)).length, 0);

    const events = spy.to(ngo.id).filter((e) => e.event === E.DONATION_EXPIRING_SOON);
    assert.equal(events.length, 1);
    assert.equal(events[0].payload.id, d.id);
    assert.equal(events[0].payload.minutesLeft, 20);
    assert.equal(spy.to(donor.id).filter((e) => e.event === E.DONATION_EXPIRING_SOON).length, 0);
  });

  it('not too early, and not after the window has ended (that is the no-show job)', async () => {
    const d = await claimed();
    assert.equal((await runPickupReminders({ now: minutesBeforeEnd(d, REMIND_BEFORE_MINUTES + 5) })).reminded, 0);
    assert.equal((await runPickupReminders({ now: minutesBeforeEnd(d, -1) })).reminded, 0);
    assert.equal((await reminders(ngo)).length, 0);
  });

  it('only CLAIMED donations: available, picked up and cancelled ones get nothing', async () => {
    const base = await createDonation(donor);
    await createDonation(donor, { status: S.PICKED_UP, claimedBy: ngo._id, claimedAt: new Date(), pickedUpAt: new Date() });
    await createDonation(donor, { status: S.CANCELLED, claimedBy: ngo._id, claimedAt: new Date() });
    const result = await runPickupReminders({ now: minutesBeforeEnd(base, 10) });
    assert.equal(result.reminded, 0);
  });

  it('a new claim of the same donation gets its own reminder', async () => {
    const d = await claimed();
    const now = minutesBeforeEnd(d, 25);
    await runPickupReminders({ now });

    // The first NGO released it and another NGO claimed it (new claimedAt).
    const other = await createUser(USER_TYPES.NGO);
    await Donation.updateOne({ _id: d._id }, { claimedBy: other._id, claimedAt: new Date(Date.now() + MIN) });
    const result = await runPickupReminders({ now: new Date(now.getTime() + 5 * MIN) });
    assert.equal(result.reminded, 1);
    assert.equal((await reminders(other)).length, 1);
    assert.equal((await reminders(ngo)).length, 1); // still just the one from its own claim
  });

  it('two overlapping runs still send only one reminder', async () => {
    const d = await claimed();
    const now = minutesBeforeEnd(d, 15);
    const [a, b] = await Promise.all([runPickupReminders({ now }), runPickupReminders({ now })]);
    assert.equal(a.reminded + b.reminded, 1);
    assert.equal((await reminders(ngo)).length, 1);
  });

  it('each claim is handled separately', async () => {
    const other = await createUser(USER_TYPES.NGO);
    const d1 = await claimed(ngo);
    await claimed(other);
    const result = await runPickupReminders({ now: minutesBeforeEnd(d1, 10) });
    assert.equal(result.reminded, 2);
    assert.equal((await reminders(ngo)).length, 1);
    assert.equal((await reminders(other)).length, 1);
  });
});
