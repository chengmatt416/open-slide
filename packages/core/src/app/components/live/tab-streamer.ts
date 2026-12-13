export type StreamState =
  | 'idle'
  | 'asking'
  | 'live'
  | 'declined'
  | 'stopped'
  | 'failed'
  | 'unsupported';

type Cropper = { fromElement(element: Element): Promise<unknown> };
type CroppableTrack = MediaStreamTrack & { cropTo(target: unknown): Promise<void> };

export const FRAME_WIDTH = 1280;
export const FRAME_HEIGHT = 720;
const MAX_BYTES = 1499996;
const QUALITIES = [0.84, 0.7, 0.55];
const SETTLE_FRAMES = 2;
const RECHECK_MS = 2000;
const NUDGE_MS = 150;
const NUDGE_TRIES = 40;
const NUDGE = [{ opacity: 1 }, { opacity: 0.999 }, { opacity: 1 }];

const cropper = () => (globalThis as { CropTarget?: Cropper }).CropTarget;

export function tabStreamSupported() {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function' &&
    cropper() !== undefined &&
    'BrowserCaptureMediaStreamTrack' in globalThis &&
    typeof HTMLVideoElement !== 'undefined' &&
    typeof HTMLVideoElement.prototype.requestVideoFrameCallback === 'function'
  );
}

export function isWholeTab(width: number, height: number) {
  return width <= 0 || height <= 0 || Math.abs(width / height - FRAME_WIDTH / FRAME_HEIGHT) > 0.05;
}

export type FrameSource = {
  getState(): StreamState;
  subscribe(listener: () => void): () => void;
  request(): Promise<void>;
  stop(): void;
  setSink(sink: ((jpeg: ArrayBuffer) => void) | null): void;
  setPace(ms: number): void;
  hold(ms: number): void;
  refresh(): void;
};

export type TabStreamer = FrameSource & { setPaused(paused: boolean): void };

export function createTabStreamer(source: () => HTMLElement | null): TabStreamer {
  let state: StreamState = tabStreamSupported() ? 'idle' : 'unsupported';
  const listeners = new Set<() => void>();
  let sink: ((jpeg: ArrayBuffer) => void) | null = null;
  let pace = 125;
  let holdUntil = 0;
  let lastEmit = 0;
  let dirty = false;
  let paused = false;
  let encoding = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let recheck: ReturnType<typeof setInterval> | undefined;
  let nudge: ReturnType<typeof setInterval> | undefined;
  let run = 0;
  let live: {
    stream: MediaStream;
    video: HTMLVideoElement;
    track: CroppableTrack;
    target: HTMLElement | null;
    skip: number;
    handle: number;
  } | null = null;
  let drawing: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D | null } | undefined;
  const surface = () => {
    if (!drawing) {
      const canvas = document.createElement('canvas');
      canvas.width = FRAME_WIDTH;
      canvas.height = FRAME_HEIGHT;
      drawing = { canvas, context: canvas.getContext('2d', { alpha: false }) };
    }
    return drawing;
  };

  const set = (next: StreamState) => {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  };

  const encode = async (canvas: HTMLCanvasElement) => {
    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      );
      if (blob && blob.size <= MAX_BYTES) return blob.arrayBuffer();
    }
    return null;
  };

  const emit = async () => {
    timer = undefined;
    if (!live || !dirty || !sink || paused || encoding) return;
    const { video } = live;
    const { canvas, context } = surface();
    if (isWholeTab(video.videoWidth, video.videoHeight) || !context) return;
    dirty = false;
    encoding = true;
    const mine = run;
    try {
      context.drawImage(video, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      lastEmit = performance.now();
      const jpeg = await encode(canvas);
      if (jpeg && mine === run) sink?.(jpeg);
    } finally {
      encoding = false;
      schedule();
    }
  };

  function schedule() {
    if (timer !== undefined || !dirty || !live || !sink || paused) return;
    const now = performance.now();
    timer = setTimeout(emit, Math.max(0, holdUntil - now, lastEmit + pace - now));
  }

  // A still page produces no new captured frame, so the video would keep showing the uncropped
  // one. A one-frame, invisible opacity change forces the capture to deliver a cropped frame.
  const settle = () => {
    clearInterval(nudge);
    let tries = 0;
    nudge = setInterval(() => {
      const current = live;
      if (!current) return clearInterval(nudge);
      const ready =
        current.skip === 0 && !isWholeTab(current.video.videoWidth, current.video.videoHeight);
      if (ready) return clearInterval(nudge);
      if (++tries > NUDGE_TRIES) {
        release();
        set('failed');
        return;
      }
      current.target?.animate(NUDGE, 120);
    }, NUDGE_MS);
  };

  const crop = async () => {
    if (!live) return;
    const target = source();
    const Target = cropper();
    if (!target || !Target || target === live.target) return;
    const mine = run;
    const handle = await Target.fromElement(target);
    if (mine !== run || !live) return;
    await live.track.cropTo(handle);
    if (mine !== run || !live) return;
    live.target = target;
    live.skip = SETTLE_FRAMES;
    settle();
  };

  const watch = () => {
    if (!live) return;
    live.handle = live.video.requestVideoFrameCallback(() => {
      if (!live) return;
      if (live.skip > 0) live.skip--;
      else {
        dirty = true;
        schedule();
      }
      watch();
    });
  };

  const release = () => {
    run++;
    clearTimeout(timer);
    timer = undefined;
    clearInterval(recheck);
    recheck = undefined;
    clearInterval(nudge);
    nudge = undefined;
    dirty = false;
    if (!live) return;
    const current = live;
    live = null;
    current.video.cancelVideoFrameCallback(current.handle);
    for (const track of current.stream.getTracks()) track.stop();
    current.video.srcObject = null;
  };

  const request = async () => {
    if (state === 'unsupported' || state === 'asking' || state === 'live') return;
    release();
    const mine = run;
    set('asking');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 15, max: 30 },
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
        audio: false,
        preferCurrentTab: true,
        surfaceSwitching: 'exclude',
      } as DisplayMediaStreamOptions);
    } catch (error) {
      if (mine !== run) return;
      const name = (error as { name?: string })?.name;
      set(name === 'NotAllowedError' || name === 'AbortError' ? 'declined' : 'failed');
      return;
    }
    if (mine !== run) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    const track = stream.getVideoTracks()[0] as CroppableTrack | undefined;
    if (track?.getSettings().displaySurface !== 'browser' || typeof track.cropTo !== 'function') {
      for (const each of stream.getTracks()) each.stop();
      set('failed');
      return;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    live = { stream, video, track, target: null, skip: SETTLE_FRAMES, handle: 0 };
    track.addEventListener('ended', () => {
      if (mine !== run) return;
      release();
      set('stopped');
    });
    try {
      await video.play();
      await crop();
    } catch {
      if (mine === run) {
        release();
        set('failed');
      }
      return;
    }
    if (mine !== run) return;
    watch();
    recheck = setInterval(() => void crop().catch(() => undefined), RECHECK_MS);
    set('live');
    dirty = true;
    schedule();
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    request,
    stop() {
      release();
      if (state !== 'unsupported') set('idle');
    },
    setSink(next) {
      sink = next;
      schedule();
    },
    setPace(ms) {
      pace = ms;
    },
    setPaused(next) {
      if (paused === next) return;
      paused = next;
      if (paused) {
        clearTimeout(timer);
        timer = undefined;
      } else {
        holdUntil = performance.now() + 250;
        dirty = true;
        schedule();
      }
    },
    hold(ms) {
      holdUntil = performance.now() + ms;
      dirty = true;
      clearTimeout(timer);
      timer = undefined;
      schedule();
    },
    refresh() {
      dirty = true;
      schedule();
    },
  };
}
