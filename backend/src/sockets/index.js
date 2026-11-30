import { Server } from 'socket.io';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { verifyAccessToken, COOKIE_NAMES } from '../utils/tokens.js';
import { ROLES } from '../constants/index.js';
import { setIo } from './emitter.js';

// Socket.io server. Served under /api so it goes through the same proxy as the API
// (Vercel forwards only /api/* to the backend). Clients only LISTEN: there are no
// client event handlers, so nobody can join another user's room or broadcast.

export const SOCKET_PATH = '/api/socket.io';

/** Minimal cookie-header parser (no extra package). */
const readCookie = (header = '', name) => {
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
};

/** Token from the httpOnly cookie, or from auth.token (dev Bearer token / non-browser clients). */
const getHandshakeToken = (socket) =>
  readCookie(socket.handshake.headers.cookie, COOKIE_NAMES.ACCESS) ||
  (typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null);

/** Authenticate the handshake: valid JWT + existing, active user. Same generic error for all failures. */
const authenticate = async (socket, next) => {
  const reject = () => next(new Error('Unauthorized'));
  try {
    const token = getHandshakeToken(socket);
    if (!token) return reject();
    const payload = verifyAccessToken(token);
    if (!mongoose.isValidObjectId(payload.id)) return reject();

    const user = await User.findById(payload.id).select('role isActive').lean();
    if (!user || !user.isActive) return reject();

    socket.data.userId = String(user._id);
    socket.data.role = user.role;
    socket.data.tokenExp = payload.exp;
    return next();
  } catch {
    return reject();
  }
};

/**
 * Attach Socket.io to the HTTP server and start the emitter.
 * @param {import('node:http').Server} httpServer
 * @returns {import('socket.io').Server}
 */
export const initSocket = (httpServer) => {
  const io = new Server(httpServer, {
    path: SOCKET_PATH,
    cors: { origin: env.CLIENT_URL, credentials: true },
  });

  io.use(authenticate);

  io.on('connection', (socket) => {
    const { userId, role, tokenExp } = socket.data;
    socket.join(`user:${userId}`);
    if (role === ROLES.ADMIN) socket.join('admins');

    // Disconnect when the access token expires; the client reconnects with a fresh one.
    if (tokenExp) {
      const msLeft = tokenExp * 1000 - Date.now();
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, msLeft));
      socket.on('disconnect', () => clearTimeout(timer));
    }
  });

  setIo(io);
  return io;
};
