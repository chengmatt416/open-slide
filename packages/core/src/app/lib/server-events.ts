import { eventSocket, eventsUrl } from './hosted/socket';
import { hosted } from './runtime';

export type ServerEvent =
  | 'open-slide:slide-changed'
  | 'open-slide:assets-changed'
  | 'open-slide:files-changed'
  | 'updated'
  | 'connect'
  | 'disconnect';

type Handler = (data: unknown) => void;

const VITE_EVENTS: Partial<Record<ServerEvent, string>> = {
  updated: 'vite:afterUpdate',
  connect: 'vite:ws:connect',
  disconnect: 'vite:ws:disconnect',
};

let opened: ReturnType<typeof eventSocket> | null = null;
// Connects on first use, so a page that never listens, such as the live
// audience view, doesn't need a signed-in session.
function hostedSocket() {
  if (!hosted || typeof window === 'undefined') return null;
  opened ??= eventSocket(eventsUrl(import.meta.env.BASE_URL, window.location));
  return opened;
}

/** Listens for a server event; returns the unsubscribe. */
export function onServerEvent(event: ServerEvent, handler: Handler): () => void {
  const socket = hostedSocket();
  if (socket) return socket.on(event, handler);
  const hot = import.meta.hot;
  if (!hot) return () => {};
  const name = VITE_EVENTS[event] ?? event;
  hot.on(name, handler);
  return () => hot.off(name, handler);
}

export function sendServerEvent(event: 'open-slide:current', data: unknown): void {
  const socket = hostedSocket();
  if (socket) socket.send(event, data);
  else import.meta.hot?.send(event, data);
}

/** A hosted backend has no HMR, so a reloaded deck announces itself. */
export function announceUpdate(): void {
  hostedSocket()?.emit('updated');
}

/** Listens for raw events on the hosted socket, such as the deck list changing. */
export function onHostedEvent(event: string, handler: Handler): () => void {
  const socket = hostedSocket();
  return socket ? socket.on(event, handler) : () => {};
}
