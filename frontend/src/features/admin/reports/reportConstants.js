import { REPORT_STATUS as RS } from '@/constants/index.js';

// Admin reports UI constants. Owner: Jay.

/** Mirrors REPORT_RESOLUTION_ACTIONS in backend/src/validators/admin.reports.validators.js. */
export const REPORT_RESOLUTION_ACTIONS = Object.freeze({
  NONE: 'NONE',
  WARN_USER: 'WARN_USER',
  SUSPEND_USER: 'SUSPEND_USER',
});

export const RESOLUTION_ACTION_TEXT = Object.freeze({
  NONE: 'No action on the user',
  WARN_USER: 'Warn the user (they get a notification with your note)',
  SUSPEND_USER: 'Suspend the user (they are logged out and blocked)',
});

export const NOTE_LIMITS = Object.freeze({ MIN: 5, MAX: 1000 });

/** Status tabs, in queue order. '' = all. */
export const STATUS_TABS = Object.freeze([
  { value: RS.OPEN, label: 'Open' },
  { value: RS.IN_REVIEW, label: 'In review' },
  { value: RS.RESOLVED, label: 'Resolved' },
  { value: RS.DISMISSED, label: 'Dismissed' },
  { value: '', label: 'All' },
]);

export const STATUS_TEXT = Object.freeze({
  [RS.OPEN]: 'Open',
  [RS.IN_REVIEW]: 'In review',
  [RS.RESOLVED]: 'Resolved',
  [RS.DISMISSED]: 'Dismissed',
});

export const STATUS_STYLES = Object.freeze({
  [RS.OPEN]: 'bg-amber-100 text-amber-800 ring-amber-600/20',
  [RS.IN_REVIEW]: 'bg-blue-100 text-blue-800 ring-blue-600/20',
  [RS.RESOLVED]: 'bg-green-100 text-green-800 ring-green-600/20',
  [RS.DISMISSED]: 'bg-gray-100 text-gray-700 ring-gray-500/20',
});

/** Account type labels (label('NGO') would read "Ngo"). */
export const USER_TYPE_TEXT = Object.freeze({ DONOR: 'Donor', NGO: 'NGO' });
export const userTypeText = (type) => USER_TYPE_TEXT[type] ?? type ?? '';

export const AUDIT_TEXT = Object.freeze({
  REPORT_RESOLVED: 'Resolved',
  REPORT_DISMISSED: 'Dismissed',
});
