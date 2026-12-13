import { gpuRuntime } from 'virtual:open-slide/gpu';
import { type AnimationSpec, type GpuShader, gpuShaderOf } from './spec';

type Vec4 = [number, number, number, number];

type Texture = { readonly gpu: unknown; destroy(): void };
type Effect = {
  set(values: Record<string, unknown>): Effect;
  compile(target: { colors: string[] }): Promise<unknown>;
  dispose(): void;
};
type Surface = { dispose(): void };
type Device = {
  readonly gpu: {
    queue: {
      copyExternalImageToTexture(
        source: { source: HTMLCanvasElement },
        destination: { texture: unknown; premultipliedAlpha: boolean },
        size: [number, number],
      ): void;
    };
  };
  readonly lost: Promise<unknown>;
};

/** The slice of `vgpu` the shader effects use. */
export type Vgpu = {
  init(): Promise<Device>;
  sampler(gpu: Device, desc: { minFilter: 'linear'; magFilter: 'linear' }): unknown;
  surface(
    gpu: Device,
    canvas: HTMLCanvasElement,
    opts: { size: [number, number]; clearColor: Vec4; alphaMode: 'premultiplied' },
  ): Surface;
  texture(
    gpu: Device,
    opts: {
      kind: '2d';
      size: [number, number];
      format: 'rgba8unorm';
      usage: ['texture_binding', 'copy_dst', 'render_attachment'];
    },
  ): Texture;
  effect(gpu: Device, shader: unknown, opts: { label: string }): Effect;
  frame(gpu: Device, cb: (frame: { pass(target: Surface, body: Effect): void }) => void): unknown;
};

export type GpuRuntime = {
  load: () => Promise<Vgpu>;
  shaders: Record<GpuShader, unknown>;
};

type Runtime = {
  vgpu: Vgpu;
  gpu: Device;
  smp: unknown;
  shaders: GpuRuntime['shaders'];
  warm: Map<GpuShader, Promise<unknown>>;
};
type Snapshot = { image: HTMLCanvasElement; key: string };

// Room around the element for effects that push pixels past its box.
const PAD: Record<GpuShader, number> = {
  dissolve: 0,
  burn: 0,
  pixelate: 0,
  ripple: 24,
  glitch: 32,
  melt: 0,
  shimmer: 0,
  wobble: 24,
};

let runtime: Runtime | null = null;
let loading: Promise<Runtime | null> | null = null;
let queue: Promise<unknown> = Promise.resolve();
const snapshots = new WeakMap<HTMLElement, Snapshot>();
const pending = new WeakMap<HTMLElement, Promise<void>>();
const fontCss = new WeakMap<Element, Promise<string>>();

const supported = () =>
  gpuRuntime !== null && typeof navigator !== 'undefined' && 'gpu' in navigator;

function loadRuntime(): Promise<Runtime | null> {
  const source = gpuRuntime;
  if (!source || !supported()) return Promise.resolve(null);
  loading ??= (async () => {
    try {
      const vgpu = await source.load();
      const gpu = await vgpu.init();
      const smp = vgpu.sampler(gpu, { minFilter: 'linear', magFilter: 'linear' });
      const loaded: Runtime = { vgpu, gpu, smp, shaders: source.shaders, warm: new Map() };
      runtime = loaded;
      void gpu.lost.then(() => {
        if (runtime === loaded) runtime = null;
        loading = null;
      });
      return loaded;
    } catch (err) {
      console.warn('[open-slide] WebGPU is unavailable; shader animations play with CSS.', err);
      return null;
    }
  })();
  return loading;
}

const keyOf = (el: HTMLElement) => `${el.offsetWidth}x${el.offsetHeight}:${el.innerHTML.length}`;

// Pipelines compile on first draw, which stalls the first click that uses one.
function warm(rt: Runtime, shader: GpuShader): Promise<unknown> {
  let job = rt.warm.get(shader);
  if (!job) {
    const fx = rt.vgpu.effect(rt.gpu, rt.shaders[shader], { label: `open-slide ${shader}` });
    const format = (navigator as Navigator & { gpu: { getPreferredCanvasFormat(): string } }).gpu;
    job = fx
      .compile({ colors: [format.getPreferredCanvasFormat()] })
      .catch(() => {})
      .finally(() => fx.dispose());
    rt.warm.set(shader, job);
  }
  return job;
}

export type GpuTarget = { el: HTMLElement; shader: GpuShader };

/**
 * Loads the GPU, compiles the shaders and snapshots the elements ahead of
 * their animations. Resolves once done; without vgpu or WebGPU, at once.
 */
export function prepareGpu(targets: GpuTarget[]): Promise<void> {
  if (!supported() || targets.length === 0) return Promise.resolve();
  const shaders = new Set(targets.map((t) => t.shader));
  const jobs: Promise<unknown>[] = [
    loadRuntime().then((rt) => rt && Promise.all([...shaders].map((s) => warm(rt, s)))),
  ];
  for (const el of new Set(targets.map((t) => t.el))) jobs.push(snapshot(el));
  return Promise.all(jobs).then(() => undefined);
}

function snapshot(el: HTMLElement): Promise<void> {
  if (snapshots.get(el)?.key === keyOf(el)) return Promise.resolve();
  const inflight = pending.get(el);
  if (inflight) return inflight;
  const job = queue
    .then(() => capture(el))
    .catch((err) => console.warn('[open-slide] could not snapshot an animated element', err))
    .finally(() => pending.delete(el));
  queue = job;
  pending.set(el, job);
  return job;
}

const SNAP_CLIP = 'inset(50%)';

async function capture(el: HTMLElement) {
  await document.fonts?.ready;
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!el.isConnected || !w || !h) return;
  const key = keyOf(el);
  const { toCanvas, getFontEmbedCSS } = await import('html-to-image');
  const scope = el.closest<HTMLElement>('[data-osd-canvas]') ?? document.body;
  let fonts = fontCss.get(scope);
  if (!fonts) {
    fonts = getFontEmbedCSS(scope).catch(() => '');
    fontCss.set(scope, fonts);
  }
  const ratio = Math.min(2, Math.max(1, devicePixels(el)));
  const clipPath = getComputedStyle(el).clipPath;
  const saved = { visibility: el.style.visibility, clipPath: el.style.clipPath };
  // The clone copies each child's inherited visibility, so a hidden entrance
  // has to be shown while it is copied; the clip keeps it off screen meanwhile.
  el.style.visibility = 'visible';
  el.style.clipPath = SNAP_CLIP;
  try {
    const image = await toCanvas(el, {
      width: w,
      height: h,
      pixelRatio: ratio,
      skipAutoScale: true,
      fontEmbedCSS: await fonts,
      style: {
        visibility: 'visible',
        clipPath,
        opacity: '1',
        margin: '0',
        transform: 'none',
        translate: 'none',
        rotate: 'none',
        scale: 'none',
      },
    });
    snapshots.set(el, { image, key });
  } finally {
    if (el.style.visibility === 'visible') el.style.visibility = saved.visibility;
    if (el.style.clipPath === SNAP_CLIP) el.style.clipPath = saved.clipPath;
  }
}

let colorProbe: CanvasRenderingContext2D | null = null;

function toRgba(color: string | undefined): Vec4 {
  colorProbe ??= document.createElement('canvas').getContext('2d');
  if (!colorProbe || !color) return [1, 1, 1, 1];
  colorProbe.fillStyle = '#ffffff';
  colorProbe.fillStyle = color;
  const value = String(colorProbe.fillStyle);
  if (value.startsWith('#')) {
    const n = Number.parseInt(value.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  const parts = value.match(/[\d.]+/g)?.map(Number) ?? [255, 255, 255, 1];
  return [parts[0] / 255, parts[1] / 255, parts[2] / 255, parts[3] ?? 1];
}

/** Device pixels per CSS pixel of the element, slide scaling included. */
function devicePixels(el: HTMLElement) {
  const scale = el.getBoundingClientRect().width / el.offsetWidth || 1;
  return (window.devicePixelRatio || 1) * scale;
}

function shiftOrigin(origin: string, pad: number) {
  const [x, y] = origin.split(' ').map((part) => Number.parseFloat(part) || 0);
  return `${x + pad}px ${y + pad}px`;
}

/**
 * Plays `spec` on `el` with its shader, over a canvas laid exactly on the
 * element, which stays hidden meanwhile. Returns the animation that times it,
 * or null when the GPU or the snapshot isn't ready so the caller uses CSS.
 */
export function playOnGpu(el: HTMLElement, spec: AnimationSpec, start: number): Animation | null {
  const shader = gpuShaderOf(spec.effect);
  if (!shader) return null;
  const rt = runtime;
  const shot = snapshots.get(el);
  const host = el.offsetParent;
  if (!rt || !shot || shot.key !== keyOf(el) || !(host instanceof HTMLElement)) {
    void prepareGpu([{ el, shader }]);
    return null;
  }

  const pad = PAD[shader];
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const style = getComputedStyle(el);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('data-osd-gpu-layer', shader);
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    left: `${el.offsetLeft - pad}px`,
    top: `${el.offsetTop - pad}px`,
    width: `${w + pad * 2}px`,
    height: `${h + pad * 2}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: style.zIndex,
    opacity: style.opacity,
    transform: style.transform,
    transformOrigin: shiftOrigin(style.transformOrigin, pad),
    translate: style.translate,
    rotate: style.rotate,
    scale: style.scale,
  });
  host.appendChild(canvas);

  const { vgpu, gpu, smp } = rt;
  const size: [number, number] = [shot.image.width, shot.image.height];
  const density = Math.min(3, Math.max(0.25, devicePixels(el)));
  let surface: Surface | null = null;
  let texture: Texture | null = null;
  let effect: Effect | null = null;
  const release = () => {
    effect?.dispose();
    surface?.dispose();
    texture?.destroy();
    canvas.remove();
  };
  try {
    surface = vgpu.surface(gpu, canvas, {
      size: [
        Math.max(1, Math.round((w + pad * 2) * density)),
        Math.max(1, Math.round((h + pad * 2) * density)),
      ],
      clearColor: [0, 0, 0, 0],
      alphaMode: 'premultiplied',
    });
    texture = vgpu.texture(gpu, {
      kind: '2d',
      size,
      format: 'rgba8unorm',
      usage: ['texture_binding', 'copy_dst', 'render_attachment'],
    });
    gpu.gpu.queue.copyExternalImageToTexture(
      { source: shot.image },
      { texture: texture.gpu, premultipliedAlpha: true },
      size,
    );
    effect = vgpu.effect(gpu, rt.shaders[shader], { label: `open-slide ${shader}` });
  } catch (err) {
    console.warn('[open-slide] could not start a shader animation; using CSS', err);
    release();
    return null;
  }

  const driver = canvas.animate(null, {
    duration: spec.duration,
    delay: start,
    easing: spec.easing,
    iterations: spec.kind === 'emphasis' ? spec.repeat : 1,
    fill: 'both',
  });
  const params = {
    box: [w, h],
    pad: [pad, pad],
    progress: 0,
    time: 0,
    seed: (el.offsetLeft * 0.37 + el.offsetTop * 0.11) % 97,
    color: toRgba(spec.color),
  };
  const begin = performance.now();
  let raf = 0;
  const draw = () => {
    const progress = driver.effect?.getComputedTiming().progress ?? 1;
    params.progress = spec.kind === 'exit' ? 1 - progress : progress;
    params.time = (performance.now() - begin) / 1000;
    const fx = effect as Effect;
    try {
      fx.set({ params, src: texture, smp });
      vgpu.frame(gpu, (frame) => frame.pass(surface as Surface, fx));
    } catch (err) {
      console.warn('[open-slide] a shader animation stopped early', err);
      driver.finish();
      return;
    }
    raf = requestAnimationFrame(draw);
  };
  draw();
  const end = () => {
    cancelAnimationFrame(raf);
    release();
  };
  driver.finished.then(end, end);
  return driver;
}
