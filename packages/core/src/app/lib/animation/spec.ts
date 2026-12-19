export type AnimationKind = 'entrance' | 'emphasis' | 'exit' | 'motion';
export type AnimationTrigger = 'click' | 'with' | 'after';
export type AnimationDirection =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'horizontal'
  | 'vertical';

type EffectInfo = {
  kind: AnimationKind;
  duration: number;
  easing: string;
  directions?: readonly AnimationDirection[];
};

const SIDES = ['left', 'right', 'top', 'bottom'] as const;
const FLY = [
  'bottom',
  'left',
  'right',
  'top',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
] as const;
const AXES = ['vertical', 'horizontal'] as const;

const SMOOTH = 'cubic-bezier(0.16, 1, 0.3, 1)';
const ACCELERATE = 'cubic-bezier(0.7, 0, 0.84, 0)';
const BACK = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const GENTLE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SPRING = 'cubic-bezier(0.3, 1.35, 0.5, 1)';

export const EASINGS: Record<string, string> = {
  linear: 'linear',
  ease: 'ease',
  'ease-in': 'ease-in',
  'ease-out': 'ease-out',
  'ease-in-out': 'ease-in-out',
  smooth: SMOOTH,
  accelerate: ACCELERATE,
  back: BACK,
  gentle: GENTLE,
  spring: SPRING,
};

const entrance = (
  duration: number,
  easing = SMOOTH,
  directions?: readonly AnimationDirection[],
): EffectInfo => ({ kind: 'entrance', duration, easing, directions });
const emphasis = (duration: number, easing = 'ease-in-out'): EffectInfo => ({
  kind: 'emphasis',
  duration,
  easing,
});

const ENTRANCES = {
  appear: entrance(1, 'linear'),
  fade: entrance(500, 'ease-out'),
  'fly-in': entrance(650, SMOOTH, FLY),
  'float-in': entrance(700, SMOOTH, ['bottom', 'top']),
  'rise-up': entrance(800, SMOOTH),
  wipe: entrance(600, 'ease-in-out', SIDES),
  split: entrance(600, 'ease-in-out', AXES),
  circle: entrance(700, 'ease-in-out'),
  zoom: entrance(500, SMOOTH),
  'grow-turn': entrance(700, SMOOTH),
  swivel: entrance(800, SMOOTH),
  flip: entrance(700, SMOOTH),
  bounce: entrance(1000, 'linear'),
  drop: entrance(600, BACK),
  'blur-in': entrance(700, 'ease-out'),
  'spin-in': entrance(800, SMOOTH),
  dissolve: entrance(1000, 'ease-in-out'),
  burn: entrance(1400, 'ease-in-out'),
  pixelate: entrance(900, 'ease-out'),
  ripple: entrance(1200, 'ease-out'),
  glitch: entrance(800, 'linear'),
  melt: entrance(1100, SMOOTH),
  // Restrained entrances for designed motion: short travel, soft focus.
  lift: entrance(700, GENTLE),
  settle: entrance(900, GENTLE),
  focus: entrance(800, 'ease-out'),
  reveal: entrance(750, GENTLE, ['bottom', 'top', 'left', 'right']),
  drift: entrance(700, GENTLE, ['right', 'left', 'bottom', 'top']),
  pop: entrance(550, SPRING),
} satisfies Record<string, EffectInfo>;

export type EntranceEffect = keyof typeof ENTRANCES;

// Exits reuse an entrance's motion played backwards.
export const EXIT_OF = {
  disappear: 'appear',
  'fade-out': 'fade',
  'fly-out': 'fly-in',
  'float-out': 'float-in',
  'sink-down': 'rise-up',
  'wipe-out': 'wipe',
  'split-out': 'split',
  'circle-out': 'circle',
  'zoom-out': 'zoom',
  'shrink-turn': 'grow-turn',
  'swivel-out': 'swivel',
  'flip-out': 'flip',
  'blur-out': 'blur-in',
  'spin-out': 'spin-in',
  'dissolve-out': 'dissolve',
  'burn-out': 'burn',
  'pixelate-out': 'pixelate',
  'ripple-out': 'ripple',
  'glitch-out': 'glitch',
  'melt-out': 'melt',
  'lift-out': 'lift',
  'settle-out': 'settle',
  'focus-out': 'focus',
  'reveal-out': 'reveal',
  'drift-out': 'drift',
  'pop-out': 'pop',
} as const satisfies Record<string, EntranceEffect>;

export type ExitEffect = keyof typeof EXIT_OF;

const EMPHASES = {
  pulse: emphasis(500),
  grow: emphasis(500, SMOOTH),
  spin: emphasis(1000),
  teeter: emphasis(800),
  shake: emphasis(600),
  jump: emphasis(700),
  flash: emphasis(800, 'linear'),
  glow: emphasis(1200),
  highlight: emphasis(800),
  shimmer: emphasis(1100),
  wobble: emphasis(900, 'linear'),
} satisfies Record<string, EffectInfo>;

export type EmphasisEffect = keyof typeof EMPHASES;

const MOTIONS = {
  move: { kind: 'motion', duration: 800, easing: 'ease-in-out' },
} satisfies Record<string, EffectInfo>;

export type MotionEffect = keyof typeof MOTIONS;

export type AnimationEffect = EntranceEffect | ExitEffect | EmphasisEffect | MotionEffect;

const exits = Object.fromEntries(
  Object.entries(EXIT_OF).map(([name, base]) => {
    const info: EffectInfo = ENTRANCES[base];
    return [name, { ...info, kind: 'exit', easing: reverseEasing(info.easing) }];
  }),
) as Record<ExitEffect, EffectInfo>;

export const EFFECTS: Record<AnimationEffect, EffectInfo> = {
  ...ENTRANCES,
  ...exits,
  ...EMPHASES,
  ...MOTIONS,
};

function reverseEasing(easing: string) {
  if (easing === SMOOTH || easing === GENTLE || easing === 'ease-out') return ACCELERATE;
  if (easing === SPRING) return 'cubic-bezier(0.5, 0, 0.7, -0.35)';
  if (easing === BACK) return 'cubic-bezier(0.36, 0, 0.66, -0.56)';
  return easing;
}

export const isEffect = (name: string): name is AnimationEffect => Object.hasOwn(EFFECTS, name);

/** Effects drawn by a WebGPU shader when `vgpu` is installed, with a CSS stand-in otherwise. */
export const GPU_EFFECTS = {
  dissolve: 'dissolve',
  'dissolve-out': 'dissolve',
  burn: 'burn',
  'burn-out': 'burn',
  pixelate: 'pixelate',
  'pixelate-out': 'pixelate',
  ripple: 'ripple',
  'ripple-out': 'ripple',
  glitch: 'glitch',
  'glitch-out': 'glitch',
  melt: 'melt',
  'melt-out': 'melt',
  shimmer: 'shimmer',
  wobble: 'wobble',
} as const satisfies Partial<Record<AnimationEffect, string>>;

export type GpuShader = (typeof GPU_EFFECTS)[keyof typeof GPU_EFFECTS];

export const gpuShaderOf = (effect: AnimationEffect): GpuShader | undefined =>
  (GPU_EFFECTS as Partial<Record<AnimationEffect, GpuShader>>)[effect];

const DEFAULT_COLORS: Partial<Record<AnimationEffect, string>> = {
  glow: '#ffd54a',
  dissolve: '#7fd8ff',
  'dissolve-out': '#7fd8ff',
  burn: '#ff6a1a',
  'burn-out': '#ff6a1a',
  shimmer: '#ffffff',
};

export type AnimationSpec = {
  effect: AnimationEffect;
  kind: AnimationKind;
  trigger: AnimationTrigger;
  duration: number;
  delay: number;
  easing: string;
  direction?: AnimationDirection;
  order?: number;
  repeat: number;
  x: number;
  y: number;
  scale: number;
  color?: string;
  /** Extra delay per earlier copy of the same element, as `.map()` renders it. */
  stagger: number;
};

export type AnimateOptions = {
  trigger?: AnimationTrigger;
  duration?: number;
  delay?: number;
  easing?: string;
  /** Entrance direction (`from`) or exit direction (`to`). */
  from?: AnimationDirection;
  to?: AnimationDirection;
  /** Position in the page's sequence; animations without one follow in document order. */
  order?: number;
  /** Times an emphasis effect plays. */
  repeat?: number;
  /** `move` offsets in canvas pixels. */
  x?: number;
  y?: number;
  /** `grow` target scale. */
  scale?: number;
  /** Color of the `glow`, `shimmer` light, `dissolve` edge or `burn` embers. */
  color?: string;
  /** Milliseconds added per earlier sibling rendered from the same element. */
  stagger?: number;
};

const MAX_MS = 60_000;
const TRIGGERS: readonly AnimationTrigger[] = ['click', 'with', 'after'];

function parseMs(raw: string): number | null {
  const match = /^(\d+(?:\.\d+)?)(ms|s)?$/.exec(raw);
  if (!match) return null;
  const value = Number(match[1]) * (match[2] === 's' ? 1000 : 1);
  return Math.min(MAX_MS, Math.round(value));
}

function parseNumber(raw: string, min: number, max: number): number | null {
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) return null;
  return Math.min(max, Math.max(min, Number(raw)));
}

function parseEasing(raw: string): string | null {
  if (Object.hasOwn(EASINGS, raw)) return EASINGS[raw];
  if (/^cubic-bezier\((-?[\d.]+,){3}-?[\d.]+\)$/.test(raw)) return raw.replace(/,/g, ', ');
  if (/^steps\(\d{1,3}\)$/.test(raw)) return raw;
  return null;
}

/** Defaults for an effect, before any options are applied. */
export function defaultSpec(effect: AnimationEffect): AnimationSpec {
  const info = EFFECTS[effect];
  return {
    effect,
    kind: info.kind,
    trigger: 'click',
    duration: info.duration,
    delay: 0,
    easing: info.easing,
    direction: info.directions?.[0],
    repeat: 1,
    x: 0,
    y: 0,
    scale: effect === 'grow' ? 1.25 : 1,
    color: DEFAULT_COLORS[effect],
    stagger: 0,
  };
}

/** Directions an effect accepts, its default first. */
export function directionsOf(effect: AnimationEffect): readonly AnimationDirection[] {
  const base = (EXIT_OF as Record<string, EntranceEffect>)[effect] ?? effect;
  return EFFECTS[base as AnimationEffect].directions ?? [];
}

/**
 * Parses `data-animate`: animations separated by `;`, each an effect name
 * followed by `key=value` options, e.g. `fly-in from=left; pulse trigger=after`.
 * Unknown effects and options are skipped rather than failing the page.
 */
export function parseAnimations(source: string | null | undefined): AnimationSpec[] {
  if (!source) return [];
  const specs: AnimationSpec[] = [];
  for (const part of source.split(';')) {
    const [name, ...tokens] = part.trim().split(/\s+/);
    if (!name || !isEffect(name)) continue;
    const spec = defaultSpec(name);
    for (const token of tokens) {
      const eq = token.indexOf('=');
      if (eq <= 0) continue;
      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);
      switch (key) {
        case 'trigger':
          if ((TRIGGERS as readonly string[]).includes(value))
            spec.trigger = value as AnimationTrigger;
          break;
        case 'duration': {
          const ms = parseMs(value);
          if (ms !== null) spec.duration = Math.max(1, ms);
          break;
        }
        case 'delay': {
          const ms = parseMs(value);
          if (ms !== null) spec.delay = ms;
          break;
        }
        case 'easing': {
          const easing = parseEasing(value);
          if (easing) spec.easing = easing;
          break;
        }
        case 'from':
        case 'to':
          if ((directionsOf(name) as readonly string[]).includes(value))
            spec.direction = value as AnimationDirection;
          break;
        case 'order': {
          const order = parseNumber(value, 0, 9999);
          if (order !== null) spec.order = Math.round(order);
          break;
        }
        case 'repeat': {
          const repeat = parseNumber(value, 1, 20);
          if (repeat !== null) spec.repeat = Math.round(repeat);
          break;
        }
        case 'x':
        case 'y': {
          const offset = parseNumber(value, -10000, 10000);
          if (offset !== null) spec[key] = offset;
          break;
        }
        case 'scale': {
          const scale = parseNumber(value, 0.05, 20);
          if (scale !== null) spec.scale = scale;
          break;
        }
        case 'color':
          if (/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(value)) spec.color = value;
          break;
        case 'stagger': {
          const ms = parseMs(value);
          if (ms !== null) spec.stagger = Math.min(5000, ms);
          break;
        }
      }
    }
    specs.push(spec);
  }
  return specs;
}

function serializeOne(effect: AnimationEffect, options: AnimateOptions = {}): string {
  const parts: string[] = [effect];
  const kind = EFFECTS[effect].kind;
  const direction = kind === 'exit' ? (options.to ?? options.from) : (options.from ?? options.to);
  if (direction) parts.push(`${kind === 'exit' ? 'to' : 'from'}=${direction}`);
  if (options.trigger && options.trigger !== 'click') parts.push(`trigger=${options.trigger}`);
  if (options.duration !== undefined) parts.push(`duration=${Math.round(options.duration)}`);
  if (options.delay) parts.push(`delay=${Math.round(options.delay)}`);
  if (options.easing) parts.push(`easing=${options.easing.replace(/\s+/g, '')}`);
  if (options.order !== undefined) parts.push(`order=${options.order}`);
  if (options.repeat && options.repeat !== 1) parts.push(`repeat=${options.repeat}`);
  if (options.x) parts.push(`x=${options.x}`);
  if (options.y) parts.push(`y=${options.y}`);
  if (options.scale !== undefined) parts.push(`scale=${options.scale}`);
  if (options.color) parts.push(`color=${options.color}`);
  if (options.stagger) parts.push(`stagger=${Math.round(options.stagger)}`);
  return parts.join(' ');
}

export type AnimationStep = AnimationEffect | ({ effect: AnimationEffect } & AnimateOptions);

/** Writes the `data-animate` value for one or more animations. */
export function serializeAnimations(steps: readonly AnimationStep[]): string {
  return steps
    .map((step) =>
      typeof step === 'string' ? serializeOne(step) : serializeOne(step.effect, step),
    )
    .join('; ');
}

/**
 * Props that animate an element in present mode, PowerPoint-style:
 * `<div {...animate({ effect: 'fly-in', from: 'left' }, { effect: 'pulse', trigger: 'after' })}>`.
 */
export function animate(...steps: AnimationStep[]): { 'data-animate': string } {
  return { 'data-animate': serializeAnimations(steps) };
}

export const EFFECTS_BY_KIND = (['entrance', 'emphasis', 'exit', 'motion'] as const).map(
  (kind) => ({
    kind,
    effects: (Object.keys(EFFECTS) as AnimationEffect[]).filter((e) => EFFECTS[e].kind === kind),
  }),
);

const EASING_NAMES = Object.fromEntries(Object.entries(EASINGS).map(([name, css]) => [css, name]));

/** The options that differ from the effect's defaults, for writing back. */
export function specToStep(spec: AnimationSpec): AnimationStep {
  const base = defaultSpec(spec.effect);
  const step: { effect: AnimationEffect } & AnimateOptions = { effect: spec.effect };
  if (spec.trigger !== 'click') step.trigger = spec.trigger;
  if (spec.direction && spec.direction !== base.direction) step.from = spec.direction;
  if (spec.duration !== base.duration) step.duration = spec.duration;
  if (spec.delay) step.delay = spec.delay;
  if (spec.easing !== base.easing) step.easing = EASING_NAMES[spec.easing] ?? spec.easing;
  if (spec.order !== undefined) step.order = spec.order;
  if (spec.repeat !== 1) step.repeat = spec.repeat;
  if (spec.x) step.x = spec.x;
  if (spec.y) step.y = spec.y;
  if (spec.scale !== base.scale) step.scale = spec.scale;
  if (spec.color && spec.color !== base.color) step.color = spec.color;
  if (spec.stagger) step.stagger = spec.stagger;
  return step;
}

const ANIMATE_ATTR = 'data-animate';

function copyKey(el: Element): string {
  const loc = el.getAttribute('data-slide-loc');
  return loc ? `loc:${loc}` : '';
}

/**
 * Each `data-animate` element under `root` with its parsed animations. A
 * `stagger` delays every later copy of one source element (siblings that
 * `.map()` rendered from the same JSX) by that much more than the last.
 */
export function readAnimatedElements<T extends Element = HTMLElement>(
  root: ParentNode,
): { target: T; specs: AnimationSpec[] }[] {
  const elements = [...root.querySelectorAll<T>(`[${ANIMATE_ATTR}]`)];
  const seen = new Map<string, number>();
  return elements.map((target) => {
    const source = target.getAttribute(ANIMATE_ATTR) ?? '';
    const specs = parseAnimations(source);
    if (!specs.some((spec) => spec.stagger > 0)) return { target, specs };
    const loc = copyKey(target);
    const key = `${loc || `parent:${elementIndex(target.parentElement)}`}|${source}`;
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    return {
      target,
      specs: specs.map((spec) =>
        spec.stagger ? { ...spec, delay: Math.min(MAX_MS, spec.delay + spec.stagger * nth) } : spec,
      ),
    };
  });
}

const parentIds = new WeakMap<Element, number>();
let nextParentId = 0;
function elementIndex(el: Element | null): number {
  if (!el) return -1;
  let id = parentIds.get(el);
  if (id === undefined) {
    id = nextParentId++;
    parentIds.set(el, id);
  }
  return id;
}
