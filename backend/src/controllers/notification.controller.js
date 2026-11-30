import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { Notification } from '../models/Notification.js';
import { paginate } from '../utils/queryBuilder.js';

// /api/notifications for any logged-in user. Every query is scoped to req.user.id.
// The queries are one-liners, so they live here instead of a separate service.

const LIST_FIELDS = 'type title message data isRead createdAt';

export const listMine = asyncHandler(async (req, res) => {
  const { page, limit, unreadOnly } = req.query;
  const filter = { user: req.user.id, ...(unreadOnly && { isRead: false }) };
  const result = await paginate(Notification, filter, {
    page,
    limit,
    sort: '-createdAt',
    allowedSort: ['createdAt'],
    select: LIST_FIELDS,
  });
  ApiResponse.send(res, 200, result, 'Notifications fetched');
});

export const unreadCount = asyncHandler(async (req, res) => {
  const count = await Notification.countDocuments({ user: req.user.id, isRead: false });
  ApiResponse.send(res, 200, { count }, 'Unread count');
});

export const markRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user.id },
    { $set: { isRead: true } },
    { returnDocument: 'after', projection: LIST_FIELDS }
  );
  if (!notification) throw ApiError.notFound('Notification not found');
  ApiResponse.send(res, 200, { notification }, 'Marked as read');
});

export const markAllRead = asyncHandler(async (req, res) => {
  const result = await Notification.updateMany(
    { user: req.user.id, isRead: false },
    { $set: { isRead: true } }
  );
  ApiResponse.send(res, 200, { updated: result.modifiedCount }, 'All marked as read');
});
