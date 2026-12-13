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

/** Listens for a server event; returns the unsubscribe. */
export function onServerEvent(event: ServerEvent, handler: Handler): () => void {
  const hot = import.meta.hot;
  if (!hot) return () => {};
  const name = VITE_EVENTS[event] ?? event;
  hot.on(name, handler);
  return () => hot.off(name, handler);
}

export function sendServerEvent(event: 'open-slide:current', data: unknown): void {
  import.meta.hot?.send(event, data);
}
