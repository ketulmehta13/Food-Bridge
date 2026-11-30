// Development only: connect to the API's Socket.io as a user and print every live event.
// Usage: npm run dev:listen -- <access token>      (tokens from `npm run dev:users`)
// Stop with Ctrl+C.
import { io } from 'socket.io-client';
import { env } from '../src/config/env.js';

const SOCKET_PATH = '/api/socket.io';

if (env.IS_PROD) {
  console.error('Refusing to run dev:listen with NODE_ENV=production');
  process.exit(1);
}

const token = process.argv[2];
if (!token) {
  console.error('Usage: npm run dev:listen -- <access token>');
  process.exit(1);
}

const url = `http://localhost:${env.PORT}`;
const time = () => new Date().toLocaleTimeString();

const socket = io(url, { path: SOCKET_PATH, auth: { token }, reconnection: true });

socket.on('connect', () => console.log(`[${time()}] connected to ${url}${SOCKET_PATH} — waiting for events...`));
socket.on('connect_error', (err) => console.log(`[${time()}] rejected: ${err.message}`));
socket.on('disconnect', (reason) => console.log(`[${time()}] disconnected (${reason})`));
socket.onAny((event, payload) => {
  console.log(`[${time()}] ${event}`);
  console.log(JSON.stringify(payload, null, 2));
});
