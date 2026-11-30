import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { emitToUser } from '../sockets/emitter.js';
import { sendEmail, isEmailEnabled } from '../utils/email.js';
import { SOCKET_EVENTS } from '../constants/index.js';

// Save in-app notifications, push them live, optionally email. Shared by all features.
// Never throws: a notification problem must never fail the request that caused it.

/** Public shape sent over the socket. */
const toPublic = (n) => ({
  _id: n._id,
  type: n.type,
  title: n.title,
  message: n.message,
  data: n.data,
  isRead: n.isRead,
  createdAt: n.createdAt,
});

/** Email the given users (fire-and-forget; never awaited by callers). */
const emailUsers = async (userIds, { title, message }) => {
  if (userIds.length === 0 || !isEmailEnabled()) return; // no DB lookup when email is off
  try {
    const users = await User.find({ _id: { $in: userIds }, isActive: true }).select('email').lean();
    await Promise.all(
      users.map((u) => sendEmail({ to: u.email, subject: `FoodBridge: ${title}`, text: message }))
    );
  } catch (err) {
    console.error(`Notification email failed: ${err.message}`);
  }
};

/**
 * Notify several users at once (one insertMany), push notification:new to each.
 * @param {string[]} userIds
 * @param {{ type: string, title: string, message: string, data?: { donationId?: string } }} payload
 * @param {{ email?: boolean, emailUserIds?: string[] }} [opts] email: also email them (best effort);
 *   emailUserIds: restrict email to this subset (e.g. the nearest NGOs)
 * @returns {Promise<number>} how many notifications were saved (0 on failure)
 */
export const notifyMany = async (userIds, { type, title, message, data = {} }, opts = {}) => {
  const ids = [...new Set(userIds.map(String))];
  if (ids.length === 0) return 0;
  try {
    const docs = await Notification.insertMany(
      ids.map((user) => ({ user, type, title, message, data })),
      { ordered: false }
    );
    for (const doc of docs) emitToUser(doc.user, SOCKET_EVENTS.NOTIFICATION_NEW, toPublic(doc));
    if (opts.email) {
      // Email only users whose notification was actually saved.
      const saved = new Set(docs.map((d) => String(d.user)));
      const wanted = (opts.emailUserIds ?? ids).map(String).filter((id) => saved.has(id));
      void emailUsers(wanted, { title, message });
    }
    return docs.length;
  } catch (err) {
    console.error(`notifyMany(${type}) failed: ${err.message}`);
    return 0;
  }
};

/**
 * Notify one user.
 * @param {string} userId
 * @param {{ type: string, title: string, message: string, data?: object }} payload
 * @param {{ email?: boolean }} [opts]
 * @returns {Promise<number>} 1 if saved, 0 on failure
 */
export const notify = (userId, payload, opts = {}) => notifyMany([userId], payload, opts);
