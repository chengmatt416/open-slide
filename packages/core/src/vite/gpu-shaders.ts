// Every shader reads the same bindings, which `lib/animation/gpu.ts` sets:
// `progress` is how much of the element shows (0 hidden, 1 whole) for entrances
// and exits, or the cycle position for emphasis effects. Colours are
// premultiplied, as the snapshot texture and the canvas are.
const PRELUDE = /* wgsl */ `
struct Params {
  box: vec2f,
  pad: vec2f,
  progress: f32,
  time: f32,
  seed: f32,
  color: vec4f,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;

fn content(uv: vec2f) -> vec2f {
  let canvas = params.box + params.pad * 2.0;
  return (uv * canvas - params.pad) / params.box;
}

fn tap(at: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smp, clamp(at, vec2f(0.0), vec2f(1.0)), 0.0);
  let inside = all(at >= vec2f(0.0)) && all(at <= vec2f(1.0));
  return select(vec4f(0.0), c, inside);
}

fn hash(p: vec2f) -> f32 {
  let q = fract((p + params.seed) * vec2f(123.34, 456.21));
  let r = q + dot(q, q + 45.32);
  return fract(r.x * r.y);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash(i);
  let b = hash(i + vec2f(1.0, 0.0));
  let c = hash(i + vec2f(0.0, 1.0));
  let d = hash(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm(p: vec2f) -> f32 {
  var value = 0.0;
  var amp = 0.5;
  var q = p;
  for (var i = 0; i < 5; i = i + 1) {
    value = value + amp * noise(q);
    q = q * 2.03;
    amp = amp * 0.5;
  }
  // Five octaves land roughly normal around 0.475; this logistic CDF spreads
  // them evenly over 0..1 so thresholds sweep at a steady pace.
  return 1.0 / (1.0 + exp((0.475 - value) * 14.0));
}

fn playing() -> f32 {
  return step(0.001, params.progress) * step(params.progress, 0.999);
}
`;

const DISSOLVE = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let c = tap(at);
  let n = fbm(at * params.box / 50.0);
  let t = mix(-0.12, 1.12, params.progress);
  let shown = 1.0 - smoothstep(t - 0.06, t, n);
  let rim = (1.0 - smoothstep(0.0, 0.07, abs(n - t + 0.03))) * c.a * playing();
  return vec4f(c.rgb * shown + params.color.rgb * rim, max(c.a * shown, rim));
}
`;

const BURN = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let c = tap(at);
  let n = fbm(at * params.box / 110.0) * 0.7 + (1.0 - at.y) * 0.3;
  let d = n - mix(-0.1, 1.1, params.progress);
  let shown = 1.0 - smoothstep(-0.015, 0.0, d);
  let charred = 1.0 - 0.75 * smoothstep(-0.07, 0.0, d);
  let heat = 1.0 - smoothstep(0.0, 0.09, d);
  let flicker = 0.7 + 0.3 * noise(at * params.box / 16.0 + params.time * 7.0);
  let ember = heat * step(-0.015, d) * c.a * flicker * playing();
  let fire = mix(params.color.rgb, vec3f(1.0, 0.93, 0.62), heat * heat);
  return vec4f(c.rgb * shown * charred + fire * ember, max(c.a * shown, ember));
}
`;

const PIXELATE = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let p = params.progress;
  let block = max(1.0, mix(56.0, 1.0, p * p * (3.0 - 2.0 * p)));
  let cell = floor(at * params.box / block);
  let snapped = (cell + 0.5) * block / params.box;
  let c = tap(select(snapped, at, block <= 1.0));
  let shown = clamp(p * 2.2 - hash(cell + vec2f(floor(block))), 0.0, 1.0);
  return c * shown;
}
`;

const RIPPLE = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let p = params.progress;
  let rel = (at - vec2f(0.5)) * params.box;
  let r = length(rel);
  let front = p * (length(params.box) * 0.625 + 30.0) - 30.0;
  let wave = sin((r - front) / 11.0 - params.time * 4.0) * 16.0 * (1.0 - p) * exp(-abs(r - front) / 70.0);
  let dir = select(vec2f(0.0), rel / max(r, 0.0001), r > 0.0);
  let c = tap(at + dir * wave / params.box);
  let shown = 1.0 - smoothstep(front - 30.0, front + 30.0, r);
  let alpha = c.a * shown;
  let crest = max(0.0, wave / 16.0) * 0.35 * alpha;
  return vec4f(min(c.rgb * shown + vec3f(crest), vec3f(alpha)), alpha);
}
`;

const GLITCH = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let p = params.progress;
  let k = 1.0 - p;
  let tick = floor(params.time * 20.0);
  let row = floor(at.y * 14.0 + hash(vec2f(tick, 3.1)) * 6.0);
  let jolt = step(0.6, hash(vec2f(row, tick))) * (hash(vec2f(row + 7.0, tick)) - 0.5) * 0.3 * k;
  let split = 0.025 * k * (0.5 + hash(vec2f(tick, 9.2)));
  let base = at + vec2f(jolt, 0.0);
  let r = tap(base + vec2f(split, 0.0));
  let g = tap(base);
  let b = tap(base - vec2f(split, 0.0));
  let alpha = max(g.a, max(r.a, b.a));
  let scan = 1.0 - 0.25 * k * step(0.5, fract(at.y * params.box.y / 4.0));
  let flicker = select(1.0, step(0.3, hash(vec2f(tick, 5.7))), p < 0.7);
  let shown = smoothstep(0.0, 0.2, p) * flicker;
  return vec4f(vec3f(r.r, g.g, b.b) * scan, alpha) * shown;
}
`;

const MELT = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let p = params.progress;
  let lag = 0.9 * noise(vec2f(at.x * params.box.x / 26.0, 0.5));
  let drop = (1.0 - p) * (1.0 + lag);
  return tap(vec2f(at.x, at.y + drop)) * smoothstep(0.0, 0.15, p);
}
`;

const SHIMMER = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let c = tap(at);
  let x = at.x + at.y * 0.45;
  let band = exp(-pow((x - mix(-0.35, 1.8, params.progress)) / 0.09, 2.0));
  let sparkle = step(0.985, hash(floor(at * params.box / 3.0) + floor(params.time * 12.0))) * band;
  let light = params.color.rgb * (band * 0.75 + sparkle) * c.a;
  return vec4f(min(c.rgb + light, vec3f(c.a)), c.a);
}
`;

const WOBBLE = /* wgsl */ `
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let at = content(uv);
  let p = params.progress;
  let env = sin(p * 3.14159265);
  let wx = sin(at.y * 9.0 + p * 25.0) * 0.035 * env;
  let wy = sin(at.x * 7.0 + p * 19.0) * 0.025 * env;
  let squash = 1.0 + 0.06 * sin(p * 18.85) * env;
  let centered = (at - vec2f(0.5)) / vec2f(squash, 1.0 / squash) + vec2f(0.5);
  return tap(centered + vec2f(wx, wy));
}
`;

export const GPU_SHADERS = {
  dissolve: PRELUDE + DISSOLVE,
  burn: PRELUDE + BURN,
  pixelate: PRELUDE + PIXELATE,
  ripple: PRELUDE + RIPPLE,
  glitch: PRELUDE + GLITCH,
  melt: PRELUDE + MELT,
  shimmer: PRELUDE + SHIMMER,
  wobble: PRELUDE + WOBBLE,
} as const;

export type GpuShaderName = keyof typeof GPU_SHADERS;
