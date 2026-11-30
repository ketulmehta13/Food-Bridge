// The one place that pushes real-time events. Safe no-op until sockets/index.js
// calls setIo() (so tests, jobs and scripts can call it freely). Never throws.

let io = null;

/** Called by initSocket(). */
export const setIo = (server) => {
  io = server;
};

/** Test seam: replace the Socket.io server (e.g. with one that throws). */
export const setIoForTests = (fake) => {
  io = fake;
};

/** Test seam: back to "not initialised". */
export const resetIo = () => {
  io = null;
};

const safeEmit = (room, event, payload) => {
  if (!io) return;
  try {
    io.to(room).emit(event, payload);
  } catch (err) {
    console.error(`Socket emit "${event}" failed: ${err.message}`);
  }
};

/** Push an event to one user's private room. */
export const emitToUser = (userId, event, payload) => safeEmit(`user:${userId}`, event, payload);

/** Push the same event to several users. */
export const emitToUsers = (userIds, event, payload) => {
  for (const id of userIds) emitToUser(id, event, payload);
};

/** Push an event to all connected admins. */
export const emitToAdmins = (event, payload) => safeEmit('admins', event, payload);
