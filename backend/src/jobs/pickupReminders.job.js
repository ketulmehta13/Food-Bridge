import { runPickupReminders } from '../services/ngoReminders.service.js';

/** CLAIMED donations whose pickup window ends within 30 min -> one reminder to the NGO (task 13). Owner: Ketul. */
export const pickupRemindersJob = {
  name: 'pickupReminders',
  schedule: '*/5 * * * *',
  task: () => runPickupReminders(),
};
