import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from '../constants/index.js';

// In-app notification for one user. Shared by donor, NGO and admin features.
// Created only through services/notification.service.js. Deleted automatically after 30 days.

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: Object.values(NOTIFICATION_TYPES), required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 500 },
  data: {
    donationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Donation' },
    reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report' }, // REPORT_NEW (admins)
  },
  isRead: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 }); // my list / unread count
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: THIRTY_DAYS_SECONDS }); // TTL

notificationSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export const Notification = mongoose.model('Notification', notificationSchema);
