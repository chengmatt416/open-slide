import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTabStreamer, isWholeTab } from './tab-streamer';

class FakeVideo {
  requestVideoFrameCallback() {
    return 0;
  }
}

const supported = (getDisplayMedia: () => Promise<unknown>) => {
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } });
  vi.stubGlobal('CropTarget', { fromElement: async () => ({}) });
  vi.stubGlobal('BrowserCaptureMediaStreamTrack', class {});
  vi.stubGlobal('HTMLVideoElement', FakeVideo);
};

const fail = (name: string) => () => Promise.reject(Object.assign(new Error(name), { name }));

afterEach(() => vi.unstubAllGlobals());

describe('createTabStreamer', () => {
  it('reports an unsupported browser and never asks', async () => {
    const getDisplayMedia = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } });
    const streamer = createTabStreamer(() => null);
    expect(streamer.getState()).toBe('unsupported');
    await streamer.request();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(streamer.getState()).toBe('unsupported');
  });

  it('marks a refused prompt as declined and any other error as failed', async () => {
    supported(fail('NotAllowedError'));
    const refused = createTabStreamer(() => null);
    expect(refused.getState()).toBe('idle');
    await refused.request();
    expect(refused.getState()).toBe('declined');

    supported(fail('NotReadableError'));
    const broken = createTabStreamer(() => null);
    await broken.request();
    expect(broken.getState()).toBe('failed');
  });

  it('rejects a shared window or screen and releases it', async () => {
    const stop = vi.fn();
    const track = { getSettings: () => ({ displaySurface: 'monitor' }), cropTo: () => {} };
    supported(async () => ({
      getVideoTracks: () => [track],
      getTracks: () => [{ stop }],
    }));
    const streamer = createTabStreamer(() => null);
    await streamer.request();
    expect(streamer.getState()).toBe('failed');
    expect(stop).toHaveBeenCalled();
  });

  it('releases a stream that arrives after the session was stopped', async () => {
    const stop = vi.fn();
    let resolve: (stream: unknown) => void = () => {};
    supported(() => new Promise((done) => (resolve = done)));
    const streamer = createTabStreamer(() => null);
    const pending = streamer.request();
    expect(streamer.getState()).toBe('asking');
    streamer.stop();
    resolve({ getVideoTracks: () => [], getTracks: () => [{ stop }] });
    await pending;
    expect(stop).toHaveBeenCalled();
    expect(streamer.getState()).toBe('idle');
  });

  it('tells subscribers when the state changes', async () => {
    supported(fail('NotAllowedError'));
    const streamer = createTabStreamer(() => null);
    const seen: string[] = [];
    streamer.subscribe(() => seen.push(streamer.getState()));
    await streamer.request();
    expect(seen).toEqual(['asking', 'declined']);
  });
});

describe('isWholeTab', () => {
  it('accepts a 16:9 crop and rejects an uncropped or empty frame', () => {
    expect(isWholeTab(1280, 720)).toBe(false);
    expect(isWholeTab(1707, 960)).toBe(false);
    expect(isWholeTab(1280, 800)).toBe(true);
    expect(isWholeTab(0, 0)).toBe(true);
  });
});
