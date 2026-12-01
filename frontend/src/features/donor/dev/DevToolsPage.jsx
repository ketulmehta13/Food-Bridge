import { useCallback, useState } from 'react';
import Card from '@/components/ui/Card.jsx';
import { useSocketEvent, useSocketStatus } from '@/components/shared/SocketProvider.jsx';
import { SOCKET_EVENTS } from '@/constants/index.js';
import RawRequestPanel from './RawRequestPanel.jsx';

// /donor/dev-tools: development only (registered in DonorRoutes when import.meta.env.DEV).
// Raw requests (attack payloads) with the logged-in cookie session, plus a live event log.

const SAMPLE_ID = '64b7f0c2a1b2c3d4e5f60718';
const MAX_EVENTS = 30;

const PRESETS = [
  { label: 'GET my donations', method: 'GET', path: '/donor/donations' },
  { label: 'GET summary', method: 'GET', path: '/donor/summary' },
  { label: 'GET my impact', method: 'GET', path: '/impact/me' },
  { label: 'GET notifications', method: 'GET', path: '/notifications?unreadOnly=true' },
  { label: 'POST forbidden status (attack)', method: 'POST', path: '/donor/donations', body: { status: 'DISTRIBUTED' } },
  { label: 'GET someone else’s id (attack)', method: 'GET', path: `/donor/donations/${SAMPLE_ID}` },
  { label: 'GET bad id (attack)', method: 'GET', path: '/donor/donations/not-an-id' },
  { label: 'GET status[$ne] (attack)', method: 'GET', path: '/donor/donations?status[$ne]=X' },
  { label: 'GET limit=51 (attack)', method: 'GET', path: '/donor/donations?limit=51' },
  { label: 'GET summary ?donor= (attack)', method: 'GET', path: `/donor/summary?donor=${SAMPLE_ID}` },
  { label: 'PATCH edit status (attack)', method: 'PATCH', path: `/donor/donations/${SAMPLE_ID}`, body: { status: 'DISTRIBUTED' } },
  { label: 'POST OTP with a body (attack)', method: 'POST', path: `/donor/donations/${SAMPLE_ID}/otp`, body: { otp: '123456' } },
  {
    label: 'POST photo URL as JSON (attack)',
    method: 'POST',
    path: `/donor/donations/${SAMPLE_ID}/photos`,
    body: { photos: [{ url: 'https://evil.example/x.jpg' }] },
  },
];

/** Listens to one socket event (one component per event keeps the hook calls fixed). */
function EventListener({ event, onEvent }) {
  useSocketEvent(event, (payload) => onEvent(event, payload));
  return null;
}

export default function DevToolsPage() {
  const connected = useSocketStatus();
  const [events, setEvents] = useState([]);

  const add = useCallback((event, payload) => {
    setEvents((list) => [{ event, payload, at: new Date() }, ...list].slice(0, MAX_EVENTS));
  }, []);

  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">Dev tools</h1>
      <p className="text-sm text-gray-600">
        Development builds only. Requests use your login cookie; log in as another user in a second browser profile to test access rules.
      </p>

      {Object.values(SOCKET_EVENTS).map((e) => (
        <EventListener key={e} event={e} onEvent={add} />
      ))}

      <Card title="Live events" subtitle={connected ? 'Connected' : 'Not connected'}>
        {events.length === 0 ? (
          <p className="text-sm text-gray-500">No events yet. Claim or pick up one of your donations from the NGO side.</p>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-auto font-mono text-xs">
            {events.map((e, i) => (
              <li key={i}>
                <span className="text-gray-500">{e.at.toLocaleTimeString()}</span> <b>{e.event}</b> {JSON.stringify(e.payload)}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <RawRequestPanel presets={PRESETS} />
    </main>
  );
}
