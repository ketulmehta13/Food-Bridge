import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import api from '@/api/axiosInstance.js';

/**
 * One live (Socket.io) connection shared by everything inside the provider.
 * Logs in with the access-token cookie. Wrap a layout in <SocketProvider>, then:
 *
 *   useSocketEvent(SOCKET_EVENTS.DONATION_NEW, (payload) => ...);   // react to an event
 *   const connected = useSocketStatus();                              // show "Live" badge
 *
 * The server closes the connection when the 15-minute access token expires; we then
 * refresh the cookie (any API call does that) and reconnect.
 */

// Socket.io lives under the API path (e.g. /api/socket.io) so it goes through the same
// proxy as the API in production. Work out host + path from VITE_API_URL.
const API_URL = new URL(import.meta.env.VITE_API_URL || 'http://localhost:5000/api', window.location.origin);
const SOCKET_URL = API_URL.origin;
const SOCKET_PATH = `${API_URL.pathname.replace(/\/$/, '')}/socket.io`;
const RETRY_DELAY_MS = 5000;

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const listeners = useRef(new Map()); // event name -> Set of handlers
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let stopped = false;
    let retryTimer;
    const socket = io(SOCKET_URL, { path: SOCKET_PATH, withCredentials: true });

    // Refresh the login cookie (axios does that on a 401), then connect again.
    const refreshAndReconnect = () => {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(async () => {
        if (stopped) return;
        try {
          await api.get('/users/me');
        } catch {
          return; // logged out: AuthContext will send the user to the login page
        }
        if (!stopped && !socket.connected) socket.connect();
      }, RETRY_DELAY_MS);
    };

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', (reason) => {
      setConnected(false);
      // "io server disconnect" = the server closed it (token expired): reconnect ourselves.
      if (reason === 'io server disconnect') refreshAndReconnect();
    });
    socket.on('connect_error', () => {
      setConnected(false);
      refreshAndReconnect();
    });
    socket.onAny((event, payload) => {
      listeners.current.get(event)?.forEach((handler) => handler(payload));
    });

    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      socket.offAny();
      socket.disconnect();
    };
  }, []);

  const subscribe = useCallback((event, handler) => {
    if (!listeners.current.has(event)) listeners.current.set(event, new Set());
    listeners.current.get(event).add(handler);
    return () => listeners.current.get(event)?.delete(handler);
  }, []);

  const value = useMemo(() => ({ connected, subscribe }), [connected, subscribe]);
  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

/** Call `handler(payload)` whenever `event` arrives. Safe outside a provider (does nothing). */
export function useSocketEvent(event, handler) {
  const ctx = useContext(SocketContext);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!ctx) return undefined;
    return ctx.subscribe(event, (payload) => handlerRef.current(payload));
  }, [ctx, event]);
}

/** True while the live connection is up. */
export function useSocketStatus() {
  return useContext(SocketContext)?.connected ?? false;
}
