import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { LiveView, Navigation, RoomAction, RoomMessage } from '@/lib/live-room';
import { useLocale } from '@/lib/use-locale';
import { createLaserBus } from '../present/remote-laser';
import { createFrameBus } from './frame-bus';

function clientId(id: string) {
  const storageKey = `open-slide:live:${id}`;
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

export function useLive(id: string, key?: string, navigate?: (command: Navigation) => void) {
  const t = useLocale().live;
  const socket = useRef<WebSocket | null>(null);
  const [view, setView] = useState<LiveView>();
  const [ended, setEnded] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [note, setNote] = useState<{ page: number; text: string }>();
  const laser = useMemo(createLaserBus, []);
  const frames = useMemo(createFrameBus, []);
  const command = useRef(navigate);
  command.current = navigate;
  const send = useCallback((action: RoomAction | ArrayBuffer) => {
    const ws = socket.current;
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (action instanceof ArrayBuffer) {
      if (ws.bufferedAmount < 500000) ws.send(action);
    } else ws.send(JSON.stringify(action));
  }, []);

  useEffect(() => {
    if (!id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    const client = clientId(id);
    const connect = () => {
      const ws = new WebSocket(
        `${location.protocol === 'https:' ? 'wss://' : 'ws://'}${location.host}/api/live/${encodeURIComponent(id)}`,
      );
      socket.current = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        if (!stopped) send({ type: 'join', client, key });
      };
      ws.onmessage = ({ data }) => {
        if (stopped) return;
        if (data instanceof ArrayBuffer) {
          frames.emit(new Blob([data.slice(4)], { type: 'image/jpeg' }));
          setHasFrame(true);
          return;
        }
        const message = JSON.parse(data) as RoomMessage;
        if (message.type === 'view') {
          setView(message);
          retries = 0;
        } else if (message.type === 'laser') laser.emit(message.point);
        else if (message.type === 'note') setNote(message);
        else if (message.type === 'command') command.current?.(message.command);
        else toast.error(t[message.error]);
      };
      ws.onclose = ({ code }) => {
        if (stopped) return;
        setView(undefined);
        setNote(undefined);
        if (code === 4000 || code === 4003 || retries > 8) {
          setEnded(true);
          frames.clear();
          setHasFrame(false);
          return;
        }
        timer = setTimeout(connect, Math.min(8000, 500 * 2 ** retries++));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (command.current) send({ type: 'end' });
      socket.current?.close();
    };
  }, [id, key, send, t, laser, frames]);

  const editNote = (page: number, text: string) => {
    setNote({ page, text });
    send({ type: 'note', page, text });
  };
  return {
    view,
    send,
    ended,
    editNote,
    laser,
    frames,
    hasFrame,
    note: note?.page === view?.position?.index ? note?.text : undefined,
  };
}
export type LiveConnection = ReturnType<typeof useLive>;
