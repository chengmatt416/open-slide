import type { PresenterCommand } from '../present/use-presenter-channel';
import type { FrameSource, StreamState } from './tab-streamer';

const BEAT_MS = 3000;

export type RemoteStreamer = FrameSource & {
  receive(message: PresenterCommand): void;
};

export function createRemoteStreamer(send: (message: PresenterCommand) => void): RemoteStreamer {
  let state: StreamState = 'idle';
  const listeners = new Set<() => void>();
  let sink: ((jpeg: ArrayBuffer) => void) | null = null;
  let pace = 125;
  let beat: ReturnType<typeof setInterval> | undefined;

  const set = (next: StreamState) => {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  };
  const want = () => send({ type: 'share', op: 'want', sink: sink !== null, pace });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async request() {
      try {
        window.opener?.focus();
      } catch {
        // Focusing the opener is a courtesy; the browser may refuse it.
      }
      want();
      beat ??= setInterval(want, BEAT_MS);
    },
    stop() {
      clearInterval(beat);
      beat = undefined;
      send({ type: 'share', op: 'release' });
      set('idle');
    },
    setSink(next) {
      sink = next;
      if (beat) want();
    },
    setPace(ms) {
      pace = ms;
    },
    hold(ms) {
      send({ type: 'share', op: 'hold', ms });
    },
    refresh() {
      send({ type: 'share', op: 'refresh' });
    },
    receive(message) {
      if (message.type === 'share-state') set(message.state);
      else if (message.type === 'frame') sink?.(message.image);
    },
  };
}
