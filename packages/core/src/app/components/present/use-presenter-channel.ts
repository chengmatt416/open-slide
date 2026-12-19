import { useEffect, useMemo, useRef, useState } from 'react';
import type { LiveMode } from '@/lib/live-room';
import type { AudienceQr } from '@/lib/speakers';
import type { StreamState } from '../live/tab-streamer';
import type { PageTimes } from './page-timer';

export type PresenterState = {
  index: number;
  pageCount: number;
  blackout: 'black' | 'white' | null;
  startedAt: number; // epoch ms when present mode began
  stepIndex: number;
  stepCount: number;
  pageTimes: PageTimes;
};

export type PresenterCommand =
  | { type: 'state'; state: PresenterState }
  | { type: 'goto'; index: number }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'request-state' }
  | { type: 'qr'; url: string | null; style?: AudienceQr; mode?: LiveMode }
  | { type: 'share'; op: 'want'; sink: boolean; pace: number }
  | { type: 'share'; op: 'release' }
  | { type: 'share'; op: 'hold'; ms: number }
  | { type: 'share'; op: 'refresh' }
  | { type: 'share-state'; state: StreamState }
  | { type: 'frame'; image: ArrayBuffer }
  | { type: 'question'; question: { text: string; votes: number } | null }
  | { type: 'laser'; point: { x: number; y: number } | null }
  | { type: 'projection-closed' }
  | { type: 'toggle-blackout'; mode: 'black' | 'white' }
  | { type: 'reset-timer' }
  | { type: 'switch-slide'; slideId: string };

type Handler = (msg: PresenterCommand) => void;

const SUPPORTED = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined';

// Channel ownership lives in the effect (not useMemo) so StrictMode's
// double-invoke produces a fresh channel on remount rather than leaving a
// closed one behind that throws on the next send().
export function usePresenterChannel(slideId: string, onMessage?: Handler) {
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const channelRef = useRef<BroadcastChannel | null>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!SUPPORTED) return;
    const channel = new BroadcastChannel(`open-slide:presenter:${slideId}`);
    channelRef.current = channel;
    setAvailable(true);
    const handler = (e: MessageEvent<PresenterCommand>) => {
      onMessageRef.current?.(e.data);
    };
    channel.addEventListener('message', handler);
    return () => {
      channel.removeEventListener('message', handler);
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
      setAvailable(false);
    };
  }, [slideId]);

  return useMemo(
    () => ({
      send(msg: PresenterCommand) {
        try {
          channelRef.current?.postMessage(msg);
        } catch {
          // Channel may have been closed between the availability check
          // and the send (e.g. StrictMode unmount mid-flush). Treat as no-op.
        }
      },
      available,
    }),
    [available],
  );
}
