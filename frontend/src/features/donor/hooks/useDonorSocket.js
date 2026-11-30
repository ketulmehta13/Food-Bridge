import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { getDevToken } from '../api/donor.api.js';
import { SOCKET_EVENTS } from '../../../constants/index.js';

// Socket.io is served under the API path (e.g. /api/socket.io) so it goes through the same
// proxy as the API in production. Work out host + path from VITE_API_URL.
const API_URL = new URL(import.meta.env.VITE_API_URL || 'http://localhost:5000/api', window.location.origin);
const SOCKET_URL = API_URL.origin;
const SOCKET_PATH = `${API_URL.pathname.replace(/\/$/, '')}/socket.io`;

const MAX_EVENTS = 20;

/**
 * Live donor events. Logs in with the access-token cookie, or (in dev) the Dev Token panel token.
 * Disconnects when the component using it unmounts.
 * @param {{ onEvent?: (event: string, payload: object) => void }} [opts]
 * @returns {{ connected: boolean, error: string|null, events: Array<{ event, payload, at }> }}
 */
export default function useDonorSocket({ onEvent } = {}) {
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState(null);
  const [events, setEvents] = useState([]);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    const token = import.meta.env.DEV ? getDevToken() : null;
    const socket = io(SOCKET_URL, {
      path: SOCKET_PATH,
      withCredentials: true,
      ...(token && { auth: { token } }),
    });

    socket.on('connect', () => {
      setConnected(true);
      setError(null);
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      setConnected(false);
      setError(err.message);
    });

    const known = new Set(Object.values(SOCKET_EVENTS));
    socket.onAny((event, payload) => {
      if (!known.has(event)) return;
      setEvents((prev) => [{ event, payload, at: new Date() }, ...prev].slice(0, MAX_EVENTS));
      onEventRef.current?.(event, payload);
    });

    return () => {
      socket.offAny();
      socket.disconnect();
    };
  }, []);

  return { connected, error, events };
}
