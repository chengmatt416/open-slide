import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  CLOSE_ENDED,
  CLOSE_REJECTED,
  type LiveView,
  type Navigation,
  type RoomAction,
  type RoomMessage,
} from '@/lib/live-room';
import { useLocale } from '@/lib/use-locale';

// Phones usually open the dev server over plain http on the LAN, where
// crypto.randomUUID is unavailable, so the id is built from getRandomValues.
function clientId(room: string) {
  const storageKey = `open-slide:live:${room}`;
  const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) return stored;
    localStorage.setItem(storageKey, random);
  } catch {}
  return random;
}

export function useLive(id: string, key?: string, onCommand?: (command: Navigation) => void) {
  const t = useLocale().live;
  const socket = useRef<WebSocket | null>(null);
  const [view, setView] = useState<LiveView>();
  const [ended, setEnded] = useState(false);
  const [note, setNote] = useState<{ page: number; text: string }>();
  const command = useRef(onCommand);
  command.current = onCommand;
  const send = useCallback((action: RoomAction) => {
    const ws = socket.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(action));
  }, []);

  useEffect(() => {
    if (!id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    const client = clientId(id);
    const connect = () => {
      const ws = new WebSocket(
        `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/__live/${encodeURIComponent(id)}`,
      );
      socket.current = ws;
      ws.onopen = () => {
        if (!stopped) ws.send(JSON.stringify({ type: 'join', client, key }));
      };
      ws.onmessage = ({ data }) => {
        if (stopped || typeof data !== 'string') return;
        const message = JSON.parse(data) as RoomMessage;
        if (message.type === 'view') {
          setView(message);
          retries = 0;
        } else if (message.type === 'note') setNote(message);
        else if (message.type === 'command') command.current?.(message.command);
        else toast.error(t[message.error]);
      };
      ws.onclose = ({ code }) => {
        if (stopped) return;
        setView(undefined);
        setNote(undefined);
        if (code === CLOSE_ENDED || code === CLOSE_REJECTED || retries > 8) {
          setEnded(true);
          return;
        }
        timer = setTimeout(connect, Math.min(8000, 500 * 2 ** retries++));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket.current?.close();
    };
  }, [id, key, t]);

  const editNote = (page: number, text: string) => {
    setNote({ page, text });
    send({ type: 'note', page, text });
  };
  const page = view?.position?.index;
  return {
    view,
    send,
    ended,
    editNote,
    note: note !== undefined && note.page === page ? note.text : undefined,
  };
}

export type LiveConnection = ReturnType<typeof useLive>;
