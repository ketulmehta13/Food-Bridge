import { runExpireDonations } from '../services/donationExpiry.service.js';

/** AVAILABLE donations past best-before -> EXPIRED (donor notified). Every 5 minutes. */
export const expireDonationsJob = {
  name: 'expireDonations',
  schedule: '*/5 * * * *',
  task: () => runExpireDonations(),
};
