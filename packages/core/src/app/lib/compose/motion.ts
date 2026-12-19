import { parseAnimations, serializeAnimations, specToStep } from '../animation/spec';
import type { Role, RoledBlock } from '../motion/roles';
import {
  choreograph,
  type MotionStyleId,
  PACING,
  type Pacing,
  type Reveal,
  transitionFor,
} from '../motion/styles';
import type { SlidePage } from '../sdk';

export type ComposeMotion = { style: MotionStyleId | 'none'; pacing: Pacing; reveal: Reveal };

export const DEFAULT_MOTION: ComposeMotion = {
  style: 'editorial',
  pacing: 'balanced',
  reveal: 'auto',
};

type Field = { column: number; role: Role; text?: string; follows?: number };

function fieldsOf(page: SlidePage): Field[] {
  const fields: Field[] = [];
  const add = (column: number, role: Role, text: string | undefined, follows?: number) => {
    if (text?.trim()) fields.push({ column, role, text, follows });
  };
  const layout = page.layout ?? 'cover';
  if (layout === 'quote') {
    add(1, 'eyebrow', page.title);
    add(30, 'title', page.quote);
    add(31, 'subtitle', page.author);
    add(32, 'subtitle', page.authorTitle, 31);
    return fields;
  }
  add(3, 'eyebrow', page.badge);
  add(1, 'title', page.title);
  add(2, 'subtitle', page.subtitle);
  switch (layout) {
    case 'cover':
      add(31, 'body', page.author);
      break;
    case 'headline-bullets':
      page.points?.forEach((p, i) => {
        add(10 + i, 'item', p);
      });
      break;
    case 'big-stat':
      add(20, 'stat', page.stat);
      add(21, 'body', page.statLabel);
      add(22, 'body', page.statContext);
      break;
    case 'split-columns':
      page.columns?.forEach((col, c) => {
        add(55 + c, 'item', col.title || ' ');
        col.items?.forEach((item, i) => {
          add(60 + c * 10 + i, 'item', item);
        });
      });
      break;
    case 'cards-grid':
      page.cards?.forEach((card, i) => {
        add(40 + i, 'item', card.title || ' ');
        add(50 + i, 'item', card.desc, 40 + i);
      });
      break;
    case 'timeline':
      page.timeline?.forEach((step, i) => {
        add(90 + i, 'item', step.step || String(i + 1));
        add(100 + i, 'item', step.title, 90 + i);
        add(110 + i, 'item', step.desc, 90 + i);
      });
      break;
    case 'code':
      add(80, 'media', page.code);
      break;
  }
  return fields;
}

const block = (line: number, field: Field, order: number): RoledBlock<null> => ({
  loc: `${line}:${field.column}`,
  kind: field.role === 'media' ? 'media' : 'text',
  rect: { x: 0, y: order, w: 1, h: 1 },
  fontSize: 0,
  text: field.text ?? '',
  uppercase: false,
  tracked: false,
  siblingKey: field.role,
  role: field.role,
  order,
  index: 0,
  ref: null,
});

function follow(value: string, extra: number): string {
  const [spec] = parseAnimations(value);
  if (!spec) return value;
  const delay = (spec.trigger === 'click' ? 0 : spec.delay) + extra;
  return serializeAnimations([
    specToStep({ ...spec, trigger: 'with', delay: Math.round(delay / 10) * 10 }),
  ]);
}

/** The `animations` a page gets from a motion style, keyed by column like the editor writes them. */
export function planPageMotion(
  page: SlidePage,
  index: number,
  total: number,
  motion: ComposeMotion,
): Record<string, string> | undefined {
  if (motion.style === 'none') return undefined;
  const line = index + 1;
  const fields = fieldsOf(page);
  const leaders = fields.filter((f) => f.follows === undefined);
  const opener = index === 0 || (index === total - 1 && leaders.length <= 4);
  const entries = choreograph(
    leaders.map((f, i) => block(line, f, i)),
    { style: motion.style, pacing: motion.pacing, reveal: motion.reveal },
    { items: 0, hasStat: false, hasHero: false, hasMedia: false, textHeavy: false, opener },
  );
  const byColumn: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.value) byColumn[entry.loc.split(':')[1]] = entry.value;
  }
  const speed = PACING[motion.pacing];
  for (const field of fields) {
    if (field.follows === undefined) continue;
    const lead = byColumn[String(field.follows)];
    const rank = fields.filter((f) => f.follows === field.follows).indexOf(field) + 1;
    if (lead) byColumn[String(field.column)] = follow(lead, 90 * rank * speed);
  }
  return Object.keys(byColumn).length ? byColumn : undefined;
}

export function deckTransition(motion: ComposeMotion): string {
  return motion.style === 'none' ? 'fade' : transitionFor(motion.style, 'match');
}
