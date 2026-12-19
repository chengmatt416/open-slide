import {
  type AnimationDirection,
  type AnimationEffect,
  type AnimationStep,
  serializeAnimations,
} from '../animation/spec';
import type { PageShape, Role, RoledBlock } from './roles';

export type MotionStyleId =
  | 'subtle'
  | 'editorial'
  | 'keynote'
  | 'cascade'
  | 'cinematic'
  | 'swiss'
  | 'momentum'
  | 'playful';

export type Pacing = 'relaxed' | 'balanced' | 'brisk';
export type Reveal = 'auto' | 'click';
export type TransitionChoice =
  | 'match'
  | 'none'
  | 'fade'
  | 'dip'
  | 'rise'
  | 'slide'
  | 'zoom'
  | 'wipe'
  | 'blur'
  | 'morph';

type Beat = {
  effect: AnimationEffect;
  duration: number;
  /** Milliseconds after the previous block started. */
  gap: number;
  from?: AnimationDirection;
  easing?: string;
  /** Gap between consecutive items of one list. */
  stagger?: number;
};

type Choreography = {
  /** The order roles enter in; blocks of one role follow reading order. */
  sequence: Role[];
  beats: Partial<Record<Role, Beat>>;
  transition: Exclude<TransitionChoice, 'match'>;
  /** Roles that stay together at the top of the page when building on click. */
  header: Role[];
};

const HEADER: Role[] = ['eyebrow', 'title', 'subtitle', 'stat', 'hero'];
const READING: Role[] = ['eyebrow', 'title', 'subtitle', 'stat', 'hero', 'media', 'body', 'item'];

export const MOTION_STYLES: Record<MotionStyleId, Choreography> = {
  subtle: {
    sequence: READING,
    header: HEADER,
    transition: 'fade',
    beats: {
      eyebrow: { effect: 'fade', duration: 520, gap: 0 },
      title: { effect: 'fade', duration: 560, gap: 60 },
      subtitle: { effect: 'fade', duration: 520, gap: 80 },
      stat: { effect: 'fade', duration: 600, gap: 60 },
      hero: { effect: 'fade', duration: 700, gap: 0 },
      media: { effect: 'fade', duration: 600, gap: 80 },
      body: { effect: 'fade', duration: 520, gap: 70 },
      item: { effect: 'fade', duration: 500, gap: 70, stagger: 50 },
    },
  },
  editorial: {
    sequence: READING,
    header: HEADER,
    transition: 'rise',
    beats: {
      eyebrow: { effect: 'fade', duration: 520, gap: 0 },
      title: { effect: 'lift', duration: 820, gap: 90 },
      subtitle: { effect: 'lift', duration: 720, gap: 150 },
      stat: { effect: 'settle', duration: 900, gap: 120 },
      hero: { effect: 'focus', duration: 1000, gap: 0 },
      media: { effect: 'lift', duration: 800, gap: 120 },
      body: { effect: 'lift', duration: 660, gap: 110 },
      item: { effect: 'lift', duration: 620, gap: 120, stagger: 80 },
    },
  },
  keynote: {
    sequence: ['stat', 'title', 'eyebrow', 'subtitle', 'hero', 'media', 'body', 'item'],
    header: HEADER,
    transition: 'dip',
    beats: {
      stat: { effect: 'settle', duration: 1000, gap: 0 },
      title: { effect: 'settle', duration: 900, gap: 80 },
      eyebrow: { effect: 'fade', duration: 520, gap: 260 },
      subtitle: { effect: 'fade', duration: 640, gap: 220 },
      hero: { effect: 'settle', duration: 1200, gap: 0 },
      media: { effect: 'settle', duration: 900, gap: 160 },
      body: { effect: 'drift', from: 'bottom', duration: 620, gap: 150 },
      item: { effect: 'drift', from: 'bottom', duration: 600, gap: 150, stagger: 120 },
    },
  },
  cascade: {
    sequence: READING,
    header: HEADER,
    transition: 'slide',
    beats: {
      eyebrow: { effect: 'fade', duration: 460, gap: 0 },
      title: { effect: 'lift', duration: 660, gap: 60 },
      subtitle: { effect: 'fade', duration: 600, gap: 120 },
      stat: { effect: 'settle', duration: 820, gap: 100 },
      hero: { effect: 'settle', duration: 900, gap: 0 },
      media: { effect: 'settle', duration: 800, gap: 100 },
      body: { effect: 'lift', duration: 600, gap: 100 },
      item: { effect: 'drift', from: 'bottom', duration: 640, gap: 140, stagger: 70 },
    },
  },
  cinematic: {
    sequence: ['hero', 'media', 'eyebrow', 'title', 'subtitle', 'stat', 'body', 'item'],
    header: ['hero', 'eyebrow', 'title', 'subtitle', 'stat'],
    transition: 'blur',
    beats: {
      hero: { effect: 'settle', duration: 1600, gap: 0 },
      media: { effect: 'settle', duration: 1300, gap: 200 },
      eyebrow: { effect: 'fade', duration: 900, gap: 320 },
      title: { effect: 'focus', duration: 1300, gap: 260 },
      subtitle: { effect: 'focus', duration: 1100, gap: 420 },
      stat: { effect: 'focus', duration: 1300, gap: 300 },
      body: { effect: 'fade', duration: 900, gap: 260 },
      item: { effect: 'fade', duration: 900, gap: 260, stagger: 180 },
    },
  },
  swiss: {
    sequence: READING,
    header: HEADER,
    transition: 'wipe',
    beats: {
      eyebrow: { effect: 'reveal', from: 'left', duration: 520, gap: 0 },
      title: { effect: 'reveal', from: 'bottom', duration: 720, gap: 80 },
      subtitle: { effect: 'reveal', from: 'bottom', duration: 620, gap: 120 },
      stat: { effect: 'reveal', from: 'bottom', duration: 800, gap: 100 },
      hero: { effect: 'wipe', from: 'left', duration: 900, gap: 0 },
      media: { effect: 'wipe', from: 'left', duration: 800, gap: 60 },
      body: { effect: 'reveal', from: 'bottom', duration: 600, gap: 90 },
      item: { effect: 'reveal', from: 'left', duration: 560, gap: 90, stagger: 60 },
    },
  },
  momentum: {
    sequence: READING,
    header: HEADER,
    transition: 'slide',
    beats: {
      eyebrow: { effect: 'drift', from: 'right', duration: 560, gap: 0 },
      title: { effect: 'drift', from: 'right', duration: 720, gap: 70 },
      subtitle: { effect: 'drift', from: 'right', duration: 660, gap: 100 },
      stat: { effect: 'drift', from: 'right', duration: 800, gap: 90 },
      hero: { effect: 'drift', from: 'right', duration: 900, gap: 0 },
      media: { effect: 'drift', from: 'right', duration: 760, gap: 80 },
      body: { effect: 'drift', from: 'right', duration: 620, gap: 80 },
      item: { effect: 'drift', from: 'right', duration: 600, gap: 80, stagger: 60 },
    },
  },
  playful: {
    sequence: READING,
    header: HEADER,
    transition: 'zoom',
    beats: {
      eyebrow: { effect: 'drift', from: 'bottom', duration: 520, gap: 0 },
      title: { effect: 'pop', duration: 660, gap: 80 },
      subtitle: { effect: 'lift', duration: 620, gap: 160 },
      stat: { effect: 'pop', duration: 720, gap: 80 },
      hero: { effect: 'settle', duration: 900, gap: 0 },
      media: { effect: 'pop', duration: 660, gap: 120 },
      body: { effect: 'lift', duration: 600, gap: 120 },
      item: { effect: 'pop', duration: 560, gap: 120, stagger: 90 },
    },
  },
};

export const MOTION_STYLE_IDS = Object.keys(MOTION_STYLES) as MotionStyleId[];

export const PACING: Record<Pacing, number> = { relaxed: 1.3, balanced: 1, brisk: 0.74 };

export type MotionOptions = {
  style: MotionStyleId;
  pacing: Pacing;
  reveal: Reveal;
};

/** What one source location should carry; `null` clears it. */
export type MotionEntry = { loc: string; value: string | null };

const round10 = (n: number) => Math.round(n / 10) * 10;

/**
 * The `data-animate` value for every moving source location on one page.
 * Copies of one location (a `.map()` list) share a value and are spaced by
 * `stagger`; folios and footers stay still.
 */
export function choreograph<T>(
  blocks: RoledBlock<T>[],
  options: MotionOptions,
  shape?: PageShape,
): MotionEntry[] {
  const style = MOTION_STYLES[options.style];
  const opener = shape?.opener ?? false;
  const speed = PACING[options.pacing] * (opener ? 1.2 : 1);
  const click = options.reveal === 'click' && !opener;
  // A figure with no title over it is the headline, so it leads like one.
  const headline = blocks.some((b) => b.role === 'title') ? null : 'stat';
  const rank = (role: Role) => {
    const i = style.sequence.indexOf(role === headline ? 'title' : role);
    return i < 0 ? style.sequence.length : i;
  };
  const moving = blocks
    .filter((b) => b.role !== 'chrome' && style.beats[b.role])
    .sort((a, b) => rank(a.role) - rank(b.role) || a.order - b.order);

  const entries: MotionEntry[] = [];
  const seen = new Map<string, number>();
  let start = 0;
  let first = true;
  let order = 0;
  let previous: RoledBlock<T> | undefined;
  for (const block of moving) {
    const beat = style.beats[block.role] as Beat;
    const onClick = click && !style.header.includes(block.role);
    const copies = seen.get(block.loc);
    if (copies !== undefined) {
      seen.set(block.loc, copies + 1);
      if (!onClick) start += (beat.stagger ?? beat.gap) * speed;
      continue;
    }
    seen.set(block.loc, 1);
    const sameList = previous?.role === 'item' && block.role === 'item';
    const gap = first ? 0 : sameList ? (beat.stagger ?? beat.gap) : beat.gap;
    start = onClick ? 0 : start + gap * speed;
    const step: AnimationStep = {
      effect: beat.effect,
      trigger: onClick ? 'click' : 'with',
      duration: round10(beat.duration * speed),
      delay: round10(start),
      order: order++,
    };
    if (beat.from) step.from = beat.from;
    if (beat.easing) step.easing = beat.easing;
    entries.push({ loc: block.loc, value: serializeAnimations([step]) });
    previous = block;
    first = false;
  }

  // A location drawn more than once moves its copies in turn.
  for (const entry of entries) {
    if ((seen.get(entry.loc) ?? 0) < 2 || !entry.value) continue;
    const block = moving.find((b) => b.loc === entry.loc) as RoledBlock<T>;
    const beat = style.beats[block.role] as Beat;
    if (click && !style.header.includes(block.role)) continue;
    entry.value += ` stagger=${round10((beat.stagger ?? beat.gap) * speed)}`;
  }
  return entries;
}

/** The style a designer would likely reach for, from what is on the page. */
export function suggestStyle(shape: PageShape): MotionStyleId {
  if (shape.opener) return shape.hasHero ? 'cinematic' : 'keynote';
  if (shape.hasStat) return 'keynote';
  if (shape.items >= 3) return 'cascade';
  if (shape.hasHero) return 'cinematic';
  return 'editorial';
}

/** One style for a whole deck, so every page moves the same way. */
export function suggestDeckStyle(shapes: PageShape[]): MotionStyleId {
  if (shapes.length === 0) return 'editorial';
  const lists = shapes.filter((s) => s.items >= 3).length;
  const stats = shapes.filter((s) => s.hasStat).length;
  const heroes = shapes.filter((s) => s.hasHero).length;
  if (stats >= Math.max(2, shapes.length * 0.3)) return 'keynote';
  if (heroes >= Math.max(2, shapes.length * 0.4)) return 'cinematic';
  if (lists >= shapes.length * 0.4) return 'cascade';
  return 'editorial';
}

export function transitionFor(style: MotionStyleId, choice: TransitionChoice) {
  return choice === 'match' ? MOTION_STYLES[style].transition : choice;
}
