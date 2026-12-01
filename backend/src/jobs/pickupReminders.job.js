// Remind the claiming NGO 30 min before the pickup window ends (task 13). Owner: Ketul.
// Placeholder from Step 0: registered now so jobs/index.js never changes again.
export const pickupRemindersJob = {
  name: 'pickupReminders',
  schedule: '*/5 * * * *',
  task: async () => ({ skipped: 'not built yet' }),
};
