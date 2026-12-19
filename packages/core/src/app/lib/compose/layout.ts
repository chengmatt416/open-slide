import type { SlidePage } from '../sdk';
import {
  HINT_OF,
  type OutlineSlide,
  parseSlide,
  parseStat,
  parseStep,
  splitPair,
  TEXT_LAYOUTS,
  type TextLayout,
} from './markdown';

export const LIMITS = {
  points: 10,
  cards: 6,
  steps: 6,
  columns: 2,
  columnItems: 6,
} as const;

/** The fields an outline owns; everything else on a page is design and survives rebuilds. */
export const CONTENT_FIELDS = [
  'layout',
  'title',
  'subtitle',
  'badge',
  'points',
  'stat',
  'statLabel',
  'statContext',
  'quote',
  'author',
  'authorTitle',
  'code',
  'codeLanguage',
  'columns',
  'cards',
  'timeline',
  'notes',
  'sample',
] as const satisfies readonly (keyof SlidePage)[];

export type PageContent = Pick<SlidePage, (typeof CONTENT_FIELDS)[number]>;

export function isTextLayout(layout: string | undefined): layout is TextLayout {
  return TEXT_LAYOUTS.includes((layout ?? 'cover') as TextLayout);
}

const realGroups = (slide: OutlineSlide) =>
  slide.groups.filter((g) => g.title || g.items.length || g.lead.length);

export function autoLayout(slide: OutlineSlide, index: number): TextLayout {
  if (slide.hint) return slide.hint;
  if (slide.code) return 'code';
  if (slide.quote && !slide.items.length && !slide.groups.length) return 'quote';
  const groups = realGroups(slide);
  if (groups.length === 2 && groups.some((g) => g.items.length)) return 'split-columns';
  if (groups.length >= 2) return 'cards-grid';
  if (!slide.items.length) {
    if (slide.stats.length === 1) return 'big-stat';
    if (slide.stats.length >= 2) return 'cards-grid';
    return index === 0 ? 'cover' : 'statement';
  }
  if (slide.items.length >= 2 && slide.items.every((i) => parseStep(i))) return 'timeline';
  if (slide.items.length >= 2 && slide.items.length <= LIMITS.cards && slide.items.every(splitPair))
    return 'cards-grid';
  return 'headline-bullets';
}

const statLine = (s: { value: string; label: string }) =>
  s.label ? `${s.value} — ${s.label}` : s.value;

/** Builds a page's content from one outline slide; what the layout can't show goes to notes. */
export function toContent(slide: OutlineSlide, layout: TextLayout): PageContent {
  const content: PageContent = { layout, title: slide.title };
  if (slide.tag) content.badge = slide.tag;
  const extra: string[] = [];
  const lead = [...slide.lead];
  const takeLead = () => lead.shift();
  const groups = realGroups(slide);
  let items = [...slide.items];
  let stats = [...slide.stats];
  let usedGroups = false;
  let usedQuote = false;
  let usedCode = false;

  switch (layout) {
    case 'cover':
      content.subtitle = takeLead();
      content.author = takeLead();
      break;
    case 'section':
      content.subtitle = takeLead();
      break;
    case 'statement':
      if (lead.length) content.subtitle = lead.splice(0).join(' ');
      break;
    case 'headline-bullets': {
      content.subtitle = takeLead();
      const points = items.length ? items : groups.flatMap((g) => [g.title, ...g.items]);
      if (!items.length) usedGroups = true;
      content.points = points.slice(0, LIMITS.points);
      extra.push(...points.slice(LIMITS.points).map((p) => `- ${p}`));
      items = [];
      break;
    }
    case 'big-stat': {
      const [first, ...rest] = stats;
      if (first) {
        content.stat = first.value;
        if (first.label) content.statLabel = first.label;
      } else if (items[0]) {
        const parsed = parseStat(items[0]);
        content.stat = parsed?.value ?? items[0];
        if (parsed?.label) content.statLabel = parsed.label;
        items = items.slice(1);
      }
      stats = rest;
      if (lead.length) content.statContext = lead.splice(0).join(' ');
      break;
    }
    case 'split-columns': {
      content.subtitle = takeLead();
      if (groups.length) {
        usedGroups = true;
        content.columns = groups.slice(0, LIMITS.columns).map((g) => ({
          title: g.title,
          items: (g.items.length ? g.items : g.lead).slice(0, LIMITS.columnItems),
        }));
        for (const g of groups.slice(LIMITS.columns))
          extra.push(`## ${g.title}`, ...g.items.map((i) => `- ${i}`));
      } else {
        const half = Math.ceil(items.length / 2);
        content.columns = [
          { title: '', items: items.slice(0, half) },
          { title: '', items: items.slice(half) },
        ];
        items = [];
      }
      break;
    }
    case 'cards-grid': {
      content.subtitle = takeLead();
      let cards: { title: string; desc: string }[];
      if (groups.length >= 2) {
        usedGroups = true;
        cards = groups.map((g) => ({ title: g.title, desc: [...g.lead, ...g.items].join(' · ') }));
      } else if (!items.length && stats.length) {
        cards = stats.map((s) => ({ title: s.value, desc: s.label }));
        stats = [];
      } else {
        cards = items.map((item) => {
          const pair = splitPair(item);
          return pair ? { title: pair[0], desc: pair[1] } : { title: item, desc: '' };
        });
        items = [];
      }
      content.cards = cards.slice(0, LIMITS.cards);
      extra.push(
        ...cards.slice(LIMITS.cards).map((c) => `- ${c.title}${c.desc ? `: ${c.desc}` : ''}`),
      );
      break;
    }
    case 'timeline': {
      content.subtitle = takeLead();
      const steps = items.map((item) => {
        const step = parseStep(item);
        if (step) return step;
        const pair = splitPair(item);
        return { step: '', title: pair ? pair[0] : item, desc: pair ? pair[1] : '' };
      });
      items = [];
      content.timeline = steps.slice(0, LIMITS.steps);
      extra.push(
        ...steps.slice(LIMITS.steps).map((s) => `- ${s.step ? `${s.step}: ` : ''}${s.title}`),
      );
      break;
    }
    case 'quote':
      usedQuote = true;
      content.quote = slide.quote?.text ?? lead.splice(0).join(' ');
      if (slide.quote?.author) content.author = slide.quote.author;
      if (slide.quote?.role) content.authorTitle = slide.quote.role;
      break;
    case 'code':
      usedCode = true;
      content.subtitle = takeLead();
      content.code = slide.code?.text ?? '';
      if (slide.code?.lang) content.codeLanguage = slide.code.lang;
      break;
  }

  extra.push(...lead.map(literal));
  extra.push(...items.map((i) => `- ${i}`));
  extra.push(...stats.map(statLine));
  if (!usedGroups)
    for (const g of groups)
      extra.push(`## ${g.title}`, ...g.lead.map(literal), ...g.items.map((i) => `- ${i}`));
  if (slide.quote && !usedQuote) {
    extra.push(`> ${slide.quote.text}`);
    if (slide.quote.author)
      extra.push(`— ${[slide.quote.author, slide.quote.role].filter(Boolean).join(', ')}`);
  }
  if (slide.code && !usedCode) extra.push(`\`\`\`${slide.code.lang ?? ''}`, slide.code.text, '```');

  const notes = [slide.notes, extra.length ? extra.join('\n') : undefined]
    .filter(Boolean)
    .join('\n\n');
  if (notes) content.notes = notes;
  for (const key of Object.keys(content) as (keyof PageContent)[]) {
    if (content[key] === undefined || content[key] === '') delete content[key];
  }
  if (!content.title) content.title = '';
  return content;
}

const one = (text: string) => text.replace(/\s*\n\s*/g, ' ').trim();

const SYNTAX_START = /^(?:#|>|[-*+•]\s|\d{1,2}[.)]\s|```|~~~|—|–|--|―|\\)/;

/** Escapes a plain line that would otherwise read as outline syntax. */
function literal(text: string): string {
  const probe = parseSlide(`# x\n${text}`);
  const plain = probe.lead.length === 1 && probe.lead[0] === text.trim();
  return plain && !SYNTAX_START.test(text) ? text : `\\${text}`;
}

function cardItem(title: string, desc: string): string {
  if (!desc) return `- ${title}`;
  return /[:：—–]/.test(title) ? `- **${title}** ${desc}` : `- ${title}: ${desc}`;
}

function stepItem(s: { step?: string; title?: string; desc?: string }): string {
  const head = s.step ? `${s.step}: ` : '';
  const title = s.title ?? '';
  return `- ${head}${title}${s.desc ? ` — ${s.desc}` : ''}`;
}

/** The outline Markdown for a page, or `null` for a page the outline can't express. */
export function pageToMarkdown(page: SlidePage, index: number, notes?: string): string | null {
  const layout = (page.layout ?? 'cover') as string;
  if (!isTextLayout(layout)) return null;
  const body: string[] = [];
  const push = (text?: string) => {
    if (text?.trim()) body.push(literal(one(text)));
  };
  if (page.badge) body.push(`Tag: ${page.badge}`);
  switch (layout) {
    case 'cover':
      push(page.subtitle);
      if (page.author) {
        if (!page.subtitle) body.push('\\');
        push(page.author);
      }
      break;
    case 'section':
    case 'statement':
      push(page.subtitle);
      break;
    case 'headline-bullets':
      push(page.subtitle);
      for (const p of page.points ?? []) if (p?.trim()) body.push(`- ${one(p)}`);
      break;
    case 'big-stat':
      if (page.stat) body.push(statLine({ value: page.stat, label: page.statLabel ?? '' }));
      push(page.statContext);
      break;
    case 'split-columns':
      push(page.subtitle);
      for (const col of page.columns ?? []) {
        body.push(`## ${col.title ?? ''}`.trimEnd());
        for (const item of col.items ?? []) if (item?.trim()) body.push(`- ${one(item)}`);
      }
      break;
    case 'cards-grid':
      push(page.subtitle);
      for (const card of page.cards ?? [])
        body.push(cardItem(one(card.title ?? ''), one(card.desc ?? '')));
      break;
    case 'timeline':
      push(page.subtitle);
      for (const step of page.timeline ?? []) body.push(stepItem(step));
      break;
    case 'quote':
      if (page.quote) body.push(`> ${one(page.quote)}`);
      if (page.author || page.authorTitle)
        body.push(
          `— ${[page.author ?? '', page.authorTitle].filter((v) => v !== undefined).join(', ')}`,
        );
      break;
    case 'code':
      push(page.subtitle);
      body.push(`\`\`\`${page.codeLanguage ?? ''}`, page.code ?? '', '```');
      break;
  }
  const note = (notes ?? page.notes)?.trim();
  if (note) body.push(`Notes: ${note}`);

  const title = (page.title ?? '').replace(/\n+/g, ' ').trim();
  const draft = [`# ${title}`.trimEnd(), ...body].join('\n');
  const needsHint = autoLayout(parseSlide(draft), index) !== layout;
  if (!needsHint) return draft;
  return [`# ${title} {${HINT_OF[layout]}}`.replace(/\s+\{/, ' {'), ...body].join('\n');
}
