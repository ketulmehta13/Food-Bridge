import { setIoForTests, resetIo } from '../../src/sockets/emitter.js';

/**
 * Record every socket emit instead of sending it.
 * @returns {{ events: Array<{ room: string, event: string, payload: object }>, restore: () => void,
 *   to: (userId) => Array }} `to(id)` = events sent to that user's room
 */
export const spyEmitter = () => {
  const events = [];
  setIoForTests({
    to: (room) => ({ emit: (event, payload) => events.push({ room, event, payload }) }),
  });
  return {
    events,
    to: (userId) => events.filter((e) => e.room === `user:${userId}`),
    restore: resetIo,
  };
};
