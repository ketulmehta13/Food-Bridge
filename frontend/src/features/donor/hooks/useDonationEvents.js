import { useRef } from 'react';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { SOCKET_EVENTS as E } from '@/constants/index.js';

/**
 * Call `handler(event, payload)` when one of the donor's donations changes live
 * (claimed, released / no-show, picked up, distributed, expired, cancelled).
 * payload.id is the donation id. Needs the SocketProvider from DonorLayout.
 */
export default function useDonationEvents(handler) {
  const ref = useRef(handler);
  ref.current = handler;

  useSocketEvent(E.DONATION_CLAIMED, (p) => ref.current(E.DONATION_CLAIMED, p));
  useSocketEvent(E.DONATION_RELEASED, (p) => ref.current(E.DONATION_RELEASED, p));
  useSocketEvent(E.DONATION_PICKED_UP, (p) => ref.current(E.DONATION_PICKED_UP, p));
  useSocketEvent(E.DONATION_DISTRIBUTED, (p) => ref.current(E.DONATION_DISTRIBUTED, p));
  useSocketEvent(E.DONATION_EXPIRED, (p) => ref.current(E.DONATION_EXPIRED, p));
  useSocketEvent(E.DONATION_CANCELLED, (p) => ref.current(E.DONATION_CANCELLED, p));
}
