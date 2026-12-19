import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../sdk';
import {
  assignRoles,
  type Block,
  type BlockKind,
  describePage,
  type PageShape,
  type Rect,
  type RoledBlock,
} from './roles';

const AREA = CANVAS_WIDTH * CANVAS_HEIGHT;
const SKIP = 'style,script,link,template,noscript,[data-osd-animation-anchor],[aria-hidden="true"]';
const MEDIA_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME']);
const ICON_MAX = 72;

export type PageAnalysis = {
  blocks: RoledBlock<HTMLElement>[];
  shape: PageShape;
  /** Locations already carrying `data-animate`, with their current value. */
  existing: Map<string, string>;
};

type Measure = { origin: DOMRect; scale: number };

function rectOf(el: Element, m: Measure): Rect {
  const r = el.getBoundingClientRect();
  return {
    x: (r.left - m.origin.left) / m.scale,
    y: (r.top - m.origin.top) / m.scale,
    w: r.width / m.scale,
    h: r.height / m.scale,
  };
}

function hidden(cs: CSSStyleDeclaration) {
  return cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0;
}

function isInline(el: Element, m: Measure): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR' || tag === 'WBR') return true;
  if (tag === 'SVG' || tag === 'IMG') {
    const r = rectOf(el, m);
    return r.w <= ICON_MAX && r.h <= ICON_MAX;
  }
  const display = getComputedStyle(el).display;
  return display === 'inline' || display === 'inline-block' || display === 'contents';
}

function ownText(el: Element): boolean {
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return true;
  }
  return false;
}

function decorated(cs: CSSStyleDeclaration): boolean {
  const bg = cs.backgroundColor;
  const paint = bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg);
  const image = cs.backgroundImage && cs.backgroundImage !== 'none';
  const border = ['Top', 'Right', 'Bottom', 'Left'].some(
    (side) =>
      Number.parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
      cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none',
  );
  return Boolean(paint || image || border || (cs.boxShadow && cs.boxShadow !== 'none'));
}

function maxFont(el: Element): number {
  let size = Number.parseFloat(getComputedStyle(el).fontSize) || 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || !node.parentElement) continue;
    size = Math.max(size, Number.parseFloat(getComputedStyle(node.parentElement).fontSize) || 0);
  }
  return size;
}

function kindOf(el: Element, cs: CSSStyleDeclaration, rect: Rect, m: Measure): BlockKind | null {
  const tag = el.tagName.toUpperCase();
  const area = rect.w * rect.h;
  if (MEDIA_TAGS.has(tag)) return 'media';
  if (tag === 'SVG') return rect.w > ICON_MAX || rect.h > ICON_MAX ? 'media' : null;
  const text = el.textContent?.trim() ?? '';
  if (!text) {
    const image = cs.backgroundImage.includes('url(');
    return image && area / AREA > 0.02 ? 'media' : null;
  }
  if (ownText(el)) return 'text';
  const children = [...el.children].filter((c) => !c.matches(SKIP));
  if (children.length > 0 && children.every((c) => isInline(c, m))) return 'text';
  if (decorated(cs) && area / AREA > 0.004 && area / AREA < 0.45) return 'card';
  return null;
}

let ids = new WeakMap<Element, number>();
let nextId = 0;
function idOf(el: Element) {
  let id = ids.get(el);
  if (id === undefined) {
    id = nextId++;
    ids.set(el, id);
  }
  return id;
}

function signature(el: Element) {
  const loc = el.getAttribute('data-slide-loc');
  const cls = typeof el.className === 'string' ? el.className.trim() : '';
  return cls || loc ? `${el.tagName}|${cls}` : '';
}

/** The page's movable blocks, found the way the layout reads. */
export function measureBlocks(root: HTMLElement): Array<Block & { ref: HTMLElement }> {
  ids = new WeakMap();
  const origin = root.getBoundingClientRect();
  const m: Measure = { origin, scale: origin.width / CANVAS_WIDTH || 1 };
  const out: Array<Block & { ref: HTMLElement }> = [];

  const push = (el: HTMLElement, kind: BlockKind, rect: Rect, siblingKey: string) => {
    const cs = getComputedStyle(el);
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    out.push({
      loc: el.getAttribute('data-slide-loc') ?? '',
      kind,
      rect,
      fontSize: kind === 'media' ? 0 : maxFont(el),
      text,
      uppercase:
        cs.textTransform === 'uppercase' || (/[a-z]/i.test(text) && text === text.toUpperCase()),
      tracked: Number.parseFloat(cs.letterSpacing) > (Number.parseFloat(cs.fontSize) || 16) * 0.04,
      siblingKey,
      ref: el,
    });
  };

  const visit = (parent: Element) => {
    const children = [...parent.children].filter(
      (c): c is HTMLElement =>
        (c instanceof HTMLElement || c instanceof SVGElement) && !c.matches(SKIP),
    ) as HTMLElement[];
    const shown = children.filter((c) => !hidden(getComputedStyle(c)));
    const groups = new Map<string, HTMLElement[]>();
    for (const child of shown) {
      if (!child.hasAttribute('data-slide-loc')) continue;
      const key = child.getAttribute('data-slide-loc') ?? '';
      const sig = signature(child);
      const list = groups.get(sig) ?? [];
      list.push(child);
      groups.set(sig, list);
      if (key && sig !== key)
        groups.set(`loc:${key}`, [...(groups.get(`loc:${key}`) ?? []), child]);
    }
    const listed = new Set<HTMLElement>();
    for (const [sig, members] of groups) {
      if (!sig || members.length < 2) continue;
      const withContent = members.filter(
        (c) => (c.textContent?.trim() ?? '') || c.querySelector('img,svg,video,canvas'),
      );
      if (withContent.length < 2) continue;
      for (const c of withContent) listed.add(c);
    }

    for (const child of shown) {
      const rect = rectOf(child, m);
      if (rect.w * rect.h < 4) continue;
      const loc = child.getAttribute('data-slide-loc');
      if (!loc || (rect.w * rect.h) / AREA >= 0.85) {
        visit(child);
        continue;
      }
      if (listed.has(child)) {
        const cs = getComputedStyle(child);
        const kind = kindOf(child, cs, rect, m) ?? (decorated(cs) ? 'card' : 'text');
        push(child, kind, rect, `${idOf(parent)}|${signature(child)}`);
        continue;
      }
      const kind = kindOf(child, getComputedStyle(child), rect, m);
      if (kind) push(child, kind, rect, '');
      else visit(child);
    }
  };
  visit(root);
  return out;
}

export function analyzePage(root: HTMLElement, index: number, total: number): PageAnalysis {
  const blocks = assignRoles(measureBlocks(root));
  const existing = new Map<string, string>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-animate][data-slide-loc]')) {
    existing.set(el.getAttribute('data-slide-loc') ?? '', el.getAttribute('data-animate') ?? '');
  }
  return { blocks, shape: describePage(blocks, index, total), existing };
}
