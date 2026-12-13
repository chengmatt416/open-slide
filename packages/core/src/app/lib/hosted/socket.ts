type Handler = (data: unknown) => void;

export type EventSocket = {
  on(event: string, handler: Handler): () => void;
  emit(event: string, data?: unknown): void;
  send(event: string, data: unknown): void;
};

const MAX_QUEUED = 32;

/**
 * Server events over a WebSocket, reconnecting with backoff. Sends made while
 * it is down are queued and flushed once it reconnects.
 */
export function eventSocket(url: string): EventSocket {
  const listeners = new Map<string, Set<Handler>>();
  const queue: string[] = [];
  let socket: WebSocket | null = null;
  let attempt = 0;

  const emit = (event: string, data?: unknown) => {
    for (const handler of listeners.get(event) ?? []) handler(data);
  };

  const connect = () => {
    const ws = new WebSocket(url);
    socket = ws;
    ws.addEventListener('open', () => {
      attempt = 0;
      for (const message of queue.splice(0)) ws.send(message);
      emit('connect');
    });
    ws.addEventListener('message', (e) => {
      if (typeof e.data !== 'string') return;
      try {
        const { event, data } = JSON.parse(e.data) as { event?: unknown; data?: unknown };
        if (typeof event === 'string') emit(event, data);
      } catch {}
    });
    ws.addEventListener('close', () => {
      if (socket !== ws) return;
      socket = null;
      emit('disconnect');
      const delay = Math.min(30_000, 500 * 2 ** attempt++);
      setTimeout(connect, delay);
    });
  };

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    connect();
  };

  return {
    on(event, handler) {
      start();
      const set = listeners.get(event) ?? new Set<Handler>();
      listeners.set(event, set);
      set.add(handler);
      return () => set.delete(handler);
    },
    emit,
    send(event, data) {
      start();
      const message = JSON.stringify({ event, data });
      if (socket?.readyState === WebSocket.OPEN) socket.send(message);
      else if (queue.length < MAX_QUEUED) queue.push(message);
    },
  };
}

export function eventsUrl(base: string, location: Location): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${base.replace(/\/?$/, '/')}__events`;
}
