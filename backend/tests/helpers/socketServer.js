import http from 'node:http';
import { io as ioClient } from 'socket.io-client';
import app from '../../src/app.js';
import { initSocket, SOCKET_PATH } from '../../src/sockets/index.js';
import { resetIo } from '../../src/sockets/emitter.js';

/** Start a real HTTP + Socket.io server on a random port. */
export const startSocketServer = async () => {
  const server = http.createServer(app);
  const io = initSocket(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    io,
    close: () =>
      new Promise((resolve) => {
        resetIo();
        io.close(() => resolve()); // also closes the HTTP server
      }),
  };
};

/**
 * Connect a client. Resolves with the socket once connected, rejects on connect_error.
 * @param {string} url
 * @param {{ token?: string, cookie?: string }} [auth]
 */
export const connectClient = (url, { token, cookie } = {}) =>
  new Promise((resolve, reject) => {
    const socket = ioClient(url, {
      path: SOCKET_PATH,
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      auth: token ? { token } : {},
      ...(cookie && { extraHeaders: { cookie } }),
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => {
      socket.close();
      reject(err);
    });
  });

/** Record every event a client receives. */
export const collectEvents = (socket) => {
  const events = [];
  socket.onAny((event, payload) => events.push({ event, payload }));
  return events;
};

/** Wait until check() is truthy (or fail after `ms`). */
export const waitFor = async (check, ms = 2000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('waitFor: condition not met in time');
};

/** Give in-flight socket messages a moment to arrive (for "received nothing" checks). */
export const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
