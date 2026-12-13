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

const socket =
  hosted && typeof window !== 'undefined'
    ? eventSocket(eventsUrl(import.meta.env.BASE_URL, window.location))
    : null;

/** Listens for a server event; returns the unsubscribe. */
export function onServerEvent(event: ServerEvent, handler: Handler): () => void {
  if (socket) return socket.on(event, handler);
  const hot = import.meta.hot;
  if (!hot) return () => {};
  const name = VITE_EVENTS[event] ?? event;
  hot.on(name, handler);
  return () => hot.off(name, handler);
}

export function sendServerEvent(event: 'open-slide:current', data: unknown): void {
  if (socket) socket.send(event, data);
  else import.meta.hot?.send(event, data);
}

/** A hosted backend has no HMR, so a reloaded deck announces itself. */
export function announceUpdate(): void {
  socket?.emit('updated');
}

/** Listens for raw events on the hosted socket, such as the deck list changing. */
export function onHostedEvent(event: string, handler: Handler): () => void {
  return socket ? socket.on(event, handler) : () => {};
}
