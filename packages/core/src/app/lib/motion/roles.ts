import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../sdk';

export type Rect = { x: number; y: number; w: number; h: number };

export type BlockKind = 'text' | 'media' | 'card';

/** One thing on a page that could move on its own, measured in canvas pixels. */
export type Block = {
  /** `line:column` of the JSX it was rendered from; copies from `.map()` share it. */
  loc: string;
  kind: BlockKind;
  rect: Rect;
  fontSize: number;
  text: string;
  uppercase: boolean;
  tracked: boolean;
  /** Blocks under one parent that look alike form a list. */
  siblingKey: string;
};

export type Role =
  | 'eyebrow'
  | 'title'
  | 'subtitle'
  | 'stat'
  | 'body'
  | 'item'
  | 'media'
  | 'hero'
  | 'chrome';

export type RoledBlock<T = unknown> = Block & {
  role: Role;
  /** Reading-order position among the page's moving blocks. */
  order: number;
  /** Position within its list, or 0. */
  index: number;
  ref: T;
};

const AREA = CANVAS_WIDTH * CANVAS_HEIGHT;
const NUMERIC = /^[\s$€£¥+\-–—~≈<>]*[\d.,]+\s*(%|x|×|k|m|b|bn|pts?|ms|s|h|[a-z]{0,3})?[\s+]*$/i;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function readingOrder(a: Block, b: Block): number {
  const band = 28;
  if (Math.abs(a.rect.y - b.rect.y) > band) return a.rect.y - b.rect.y;
  return a.rect.x - b.rect.x;
}

function isChrome(block: Block, bodySize: number): boolean {
  if (block.kind !== 'text') return false;
  const small = block.fontSize <= Math.max(20, bodySize * 0.72);
  const short = block.text.length <= 48;
  const top = block.rect.y + block.rect.h <= CANVAS_HEIGHT * 0.1;
  const bottom = block.rect.y >= CANVAS_HEIGHT * 0.88;
  return small && short && (top || bottom);
}

/**
 * Gives each block the part it plays on the page — the way a designer reads a
 * layout: the biggest type is the headline, the small tracked caps above it
 * the eyebrow, repeated siblings a list, numbers set huge a statistic, and the
 * folio and footer stay still.
 */
export function assignRoles<T>(blocks: Array<Block & { ref: T }>): RoledBlock<T>[] {
  const visible = blocks.filter((b) => b.rect.w > 1 && b.rect.h > 1);
  const textSizes = visible.filter((b) => b.kind === 'text').map((b) => b.fontSize);
  const bodySize = median(textSizes) || 32;
  const roled = visible.map((b) => ({ ...b, role: 'body' as Role, order: 0, index: 0 }));

  for (const b of roled) if (isChrome(b, bodySize)) b.role = 'chrome';

  const lists = new Map<string, typeof roled>();
  for (const b of roled) {
    if (b.role === 'chrome' || !b.siblingKey) continue;
    lists.set(b.siblingKey, [...(lists.get(b.siblingKey) ?? []), b]);
  }
  for (const members of lists.values()) {
    if (members.length < 2) continue;
    members.sort(readingOrder);
    members.forEach((b, i) => {
      b.role = 'item';
      b.index = i;
    });
  }

  for (const b of roled) {
    if (b.kind !== 'media' || b.role === 'item') continue;
    b.role = (b.rect.w * b.rect.h) / AREA >= 0.22 ? 'hero' : 'media';
  }

  const texts = roled.filter((b) => b.kind === 'text' && b.role === 'body');
  const largest = Math.max(0, ...texts.map((b) => b.fontSize));
  const headline =
    largest >= bodySize * 1.25 || texts.length === 1 || (largest >= 40 && texts.length <= 2);
  if (headline && texts.length) {
    const heads = texts.filter((b) => b.fontSize >= largest * 0.92);
    for (const b of heads) b.role = NUMERIC.test(b.text.trim()) ? 'stat' : 'title';
    const titleTop = Math.min(...heads.map((b) => b.rect.y));
    const titleBottom = Math.max(...heads.map((b) => b.rect.y + b.rect.h));
    for (const b of texts) {
      if (b.role !== 'body') continue;
      const above = b.rect.y + b.rect.h <= titleTop + 6 && titleTop - (b.rect.y + b.rect.h) < 220;
      const small = b.fontSize <= Math.max(26, largest * 0.42);
      if (above && small && b.text.length <= 60) {
        b.role = 'eyebrow';
        continue;
      }
      const below = b.rect.y >= titleBottom - 6 && b.rect.y - titleBottom < 160;
      if (below && b.fontSize < largest * 0.92 && b.fontSize >= bodySize * 0.95)
        b.role = 'subtitle';
    }
  }
  for (const b of texts) {
    if (b.role === 'body' && b.fontSize >= bodySize * 2.2 && NUMERIC.test(b.text.trim()))
      b.role = 'stat';
  }

  const moving = roled.filter((b) => b.role !== 'chrome').sort(readingOrder);
  moving.forEach((b, i) => {
    b.order = i;
  });
  return roled;
}

export type PageShape = {
  items: number;
  hasStat: boolean;
  hasHero: boolean;
  hasMedia: boolean;
  textHeavy: boolean;
  opener: boolean;
};

export function describePage(blocks: RoledBlock[], index: number, total: number): PageShape {
  const count = (role: Role) => blocks.filter((b) => b.role === role).length;
  const words = blocks
    .filter((b) => b.role === 'body' || b.role === 'item')
    .reduce((sum, b) => sum + b.text.split(/\s+/).filter(Boolean).length, 0);
  const moving = blocks.filter((b) => b.role !== 'chrome').length;
  return {
    items: count('item'),
    hasStat: count('stat') > 0,
    hasHero: count('hero') > 0,
    hasMedia: count('media') + count('hero') > 0,
    textHeavy: words > 70,
    opener: (index === 0 || index === total - 1) && moving <= 4 && count('title') > 0,
  };
}
