import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PresenterCommand } from '../present/use-presenter-channel';
import { createRemoteStreamer } from './remote-streamer';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createRemoteStreamer', () => {
  it('asks the presentation window and keeps asking until stopped', async () => {
    const sent: PresenterCommand[] = [];
    const streamer = createRemoteStreamer((message) => sent.push(message));
    await streamer.request();
    expect(sent).toEqual([{ type: 'share', op: 'want', sink: false, pace: 125 }]);
    vi.advanceTimersByTime(6000);
    expect(sent.filter((m) => m.type === 'share' && m.op === 'want')).toHaveLength(3);
    streamer.stop();
    vi.advanceTimersByTime(6000);
    expect(sent.at(-1)).toEqual({ type: 'share', op: 'release' });
    expect(sent.filter((m) => m.type === 'share' && m.op === 'want')).toHaveLength(3);
  });

  it('tells the presentation window when frames are wanted and how fast', async () => {
    const sent: PresenterCommand[] = [];
    const streamer = createRemoteStreamer((message) => sent.push(message));
    await streamer.request();
    streamer.setPace(300);
    streamer.setSink(() => {});
    expect(sent.at(-1)).toEqual({ type: 'share', op: 'want', sink: true, pace: 300 });
    streamer.setSink(null);
    expect(sent.at(-1)).toEqual({ type: 'share', op: 'want', sink: false, pace: 300 });
    streamer.stop();
  });

  it('mirrors the presentation window state and forwards its frames', () => {
    const streamer = createRemoteStreamer(() => {});
    const seen: string[] = [];
    streamer.subscribe(() => seen.push(streamer.getState()));
    streamer.receive({ type: 'share-state', state: 'asking' });
    streamer.receive({ type: 'share-state', state: 'live' });
    streamer.receive({ type: 'share-state', state: 'live' });
    expect(seen).toEqual(['asking', 'live']);
    const frames: ArrayBuffer[] = [];
    streamer.setSink((jpeg) => frames.push(jpeg));
    const image = new ArrayBuffer(8);
    streamer.receive({ type: 'frame', image });
    streamer.setSink(null);
    streamer.receive({ type: 'frame', image: new ArrayBuffer(4) });
    expect(frames).toEqual([image]);
  });

  it('forwards hold and refresh and resets on stop', () => {
    const sent: PresenterCommand[] = [];
    const streamer = createRemoteStreamer((message) => sent.push(message));
    streamer.receive({ type: 'share-state', state: 'live' });
    streamer.hold(250);
    streamer.refresh();
    expect(sent).toEqual([
      { type: 'share', op: 'hold', ms: 250 },
      { type: 'share', op: 'refresh' },
    ]);
    streamer.stop();
    expect(streamer.getState()).toBe('idle');
  });
});
