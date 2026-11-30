import { runDetectNoShows } from '../services/ngoNoShow.service.js';

/** CLAIMED donations whose pickup window ended (+ grace) -> released as NO_SHOW. Every 5 minutes. */
export const detectNoShowsJob = {
  name: 'detectNoShows',
  schedule: '*/5 * * * *',
  task: () => runDetectNoShows(),
};
