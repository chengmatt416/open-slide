export type TextLayout =
  | 'cover'
  | 'section'
  | 'statement'
  | 'headline-bullets'
  | 'big-stat'
  | 'split-columns'
  | 'cards-grid'
  | 'timeline'
  | 'quote'
  | 'code';

export const TEXT_LAYOUTS: readonly TextLayout[] = [
  'cover',
  'section',
  'statement',
  'headline-bullets',
  'big-stat',
  'split-columns',
  'cards-grid',
  'timeline',
  'quote',
  'code',
];

export const HINT_OF: Record<TextLayout, string> = {
  cover: 'cover',
  section: 'section',
  statement: 'statement',
  'headline-bullets': 'bullets',
  'big-stat': 'stat',
  'split-columns': 'columns',
  'cards-grid': 'cards',
  timeline: 'timeline',
  quote: 'quote',
  code: 'code',
};

const HINTS: Record<string, TextLayout> = {
  ...Object.fromEntries(Object.entries(HINT_OF).map(([layout, hint]) => [hint, layout])),
  ...Object.fromEntries(TEXT_LAYOUTS.map((l) => [l, l])),
  list: 'headline-bullets',
  number: 'big-stat',
  compare: 'split-columns',
};

export type OutlineGroup = { title: string; lead: string[]; items: string[] };

export type OutlineStat = { value: string; label: string };

export type OutlineSlide = {
  title: string;
  hint?: TextLayout;
  tag?: string;
  lead: string[];
  items: string[];
  groups: OutlineGroup[];
  stats: OutlineStat[];
  quote?: { text: string; author?: string; role?: string };
  code?: { lang?: string; text: string };
  notes?: string;
};

const NOTE_KEYS = [
  'notes',
  'note',
  'speaker notes',
  '備註',
  '备注',
  '講者備註',
  '讲者备注',
  'ノート',
  'メモ',
  'notas',
];
const TAG_KEYS = ['tag', 'label', 'eyebrow', '標籤', '标签', 'タグ', 'etiqueta'];

const keyed = (keys: string[]) =>
  new RegExp(
    `^(?:${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*[:：]\\s*(.*)$`,
    'i',
  );
const NOTE_RE = keyed(NOTE_KEYS);
const TAG_RE = keyed(TAG_KEYS);
const HINT_RE = /\s*\{([a-z-]+)\}\s*$/i;
const BULLET_RE = /^\s*(?:[-*+•]|\d{1,2}[.)])\s+(.*)$/;
const FENCE_RE = /^\s*(```|~~~)\s*([\w+-]*)\s*$/;
const ATTRIBUTION_RE = /^\s*(?:—|–|--|―)\s*(.+)$/;

const SYMBOL_UNIT = '(?:%|×|x|bn|mn|k|K|M|B|萬|万|億|亿|倍|兆)';
const WORD_UNIT = `(?:${SYMBOL_UNIT}|min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|years?|yrs?|pts?|ms|s|h|m|meses|mes|días|semanas|años|horas|minutos|分鐘|分钟|小時|小时|時間|個月|个月|か月|ヶ月|週間|日間|分|天|日|年|週|周|人|個|个|件|名|位|次|社|校)`;
const STAT_VALUE = String.raw`[+\-−~≈<>]?\s?[$€£¥₹]?\s?\d[\d,.]*\s?${WORD_UNIT}?\+?`;
const STAT_SEPARATED = new RegExp(`^(${STAT_VALUE})\\s*(?:[—–|]|[:：])\\s*(\\S.*)$`);
const STAT_UNIT = new RegExp(
  String.raw`^([+\-−~≈<>]?\s?(?:[$€£¥₹]\s?\d[\d,.]*\s?${SYMBOL_UNIT}?|\d[\d,.]*\s?${SYMBOL_UNIT})\+?)\s+(\S.*)$`,
);
const STAT_ALONE = new RegExp(`^(${STAT_VALUE})$`);

export function parseStat(line: string): OutlineStat | null {
  const text = line.trim();
  if (text.length > 160) return null;
  const match = text.match(STAT_SEPARATED) ?? text.match(STAT_UNIT) ?? text.match(STAT_ALONE);
  if (!match) return null;
  const value = match[1].trim();
  if (value.replace(/\D/g, '').length > 9) return null;
  return { value, label: (match[2] ?? '').trim() };
}

const STEP_TOKEN = String.raw`(?:\d{1,2}[:：]\d{2}(?:\s?(?:am|pm|AM|PM))?|(?:19|20)\d{2}(?:\s?(?:Q[1-4]|H[12]))?|Q[1-4](?:\s?(?:'|’)?(?:19|20)?\d{2})?|H[12](?:\s?\d{2,4})?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Ene|Abr|Ago|Dic)[a-z]*\.?(?:\s?\d{1,4})?|(?:Phase|Step|Stage|Week|Day|Month|Sprint|Wave|Milestone|Fase|Paso|Etapa|Semana|Día|Mes)\s?\d{1,3}|(?:ステップ|フェーズ|段階|週目|ステージ)\s?\d{1,3}|\d{1,3}\s?(?:週目|日目|か月目)|第\s?[0-9一二三四五六七八九十]+\s?(?:週|周|天|日|階段|阶段|步|個月|个月|月|期|季|年|章|課|课|回)|[0-9]{1,2}\s?月(?:\s?[0-9]{1,2}\s?日)?|(?:Now|Next|Later|Today|Soon|Hoy|Ahora|Después|現在|现在|接下來|接下来|之後|之后|未來|未来|今|次|後))`;
const STEP_RE = new RegExp(`^(${STEP_TOKEN})\\s*(?:[:：]|\\s[—–-]\\s)\\s*(\\S.*)$`, 'i');

export type StepItem = { step: string; title: string; desc: string };

export function parseStep(item: string): StepItem | null {
  const match = item.trim().match(STEP_RE);
  if (!match) return null;
  const [title, desc] = splitPair(match[2]) ?? [match[2].trim(), ''];
  return { step: match[1].trim(), title, desc };
}

const PAIR_RE = /^(?:\*\*(.+?)\*\*\s*[:：—–-]?\s*|(.+?)\s*(?:[:：]|\s[—–]\s)\s*)(\S.*)$/;

/** `Title: description` or `**Title** description`, when the title reads as a name. */
export function splitPair(item: string): [string, string] | null {
  const match = item.trim().match(PAIR_RE);
  if (!match) return null;
  const key = (match[1] ?? match[2] ?? '').trim();
  if (!key || key.length > 48 || /https?$/i.test(key) || /[.!?。！？]$/.test(key)) return null;
  return [key, match[3].trim()];
}

const stripInline = (text: string) =>
  text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

/** Splits a pasted or generated document into one Markdown block per slide. */
export function splitOutline(markdown: string): string[] {
  const cards: string[][] = [];
  let current: string[] = [];
  let fence = false;
  const flush = () => {
    if (current.some((l) => l.trim())) cards.push(current);
    current = [];
  };
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (FENCE_RE.test(raw)) fence = !fence;
    if (!fence && /^#\s/.test(raw)) {
      flush();
      current.push(raw);
      continue;
    }
    if (!fence && /^\s*(?:---+|\*\*\*+)\s*$/.test(raw)) {
      flush();
      continue;
    }
    current.push(raw);
  }
  flush();
  return cards.map((lines) => trimBlank(lines).join('\n'));
}

function trimBlank(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end);
}

export function parseSlide(markdown: string): OutlineSlide {
  const slide: OutlineSlide = { title: '', lead: [], items: [], groups: [], stats: [] };
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let group: OutlineGroup | null = null;
  let code: string[] | null = null;
  let quote: string[] | null = null;
  let notes: string[] | null = null;

  for (const raw of lines) {
    if (notes) {
      notes.push(raw);
      continue;
    }
    const fence = raw.match(FENCE_RE);
    if (code) {
      if (fence) {
        slide.code = { lang: slide.code?.lang, text: code.join('\n') };
        code = null;
      } else code.push(raw);
      continue;
    }
    if (fence) {
      code = [];
      slide.code = { lang: fence[2] || undefined, text: '' };
      continue;
    }
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('\\')) {
      (group ? group.lead : slide.lead).push(line.slice(1).trim());
      continue;
    }

    if (/^#(?:\s|$)/.test(line) && !slide.title && !slide.hint) {
      let title = line.replace(/^#\s*/, '');
      const hint = title.match(HINT_RE);
      if (hint) {
        const layout = HINTS[hint[1].toLowerCase()];
        if (layout) slide.hint = layout;
        title = title.slice(0, hint.index).trim();
      }
      slide.title = stripInline(title);
      continue;
    }
    if (/^#{2,6}\s/.test(line)) {
      group = { title: stripInline(line.replace(/^#{2,6}\s+/, '')), lead: [], items: [] };
      slide.groups.push(group);
      continue;
    }
    const note = line.match(NOTE_RE);
    if (note) {
      notes = note[1] ? [note[1]] : [];
      continue;
    }
    const tag = line.match(TAG_RE);
    if (tag && !slide.tag) {
      slide.tag = stripInline(tag[1]);
      continue;
    }
    if (line.startsWith('>')) {
      quote ??= [];
      quote.push(stripInline(line.replace(/^>\s?/, '')));
      continue;
    }
    const attribution = line.match(ATTRIBUTION_RE);
    if (attribution && quote) {
      const [author, ...role] = stripInline(attribution[1]).split(/\s*[,，、|]\s*/);
      slide.quote = { text: quote.join(' '), author, role: role.join(', ') || undefined };
      continue;
    }
    const bullet = line.match(BULLET_RE);
    if (bullet) {
      const text = stripInline(bullet[1]);
      if (text) (group ? group.items : slide.items).push(text);
      continue;
    }
    const text = stripInline(line);
    if (group) {
      group.lead.push(text);
      continue;
    }
    const stat = parseStat(text);
    if (stat) {
      slide.stats.push(stat);
      continue;
    }
    slide.lead.push(text);
  }
  if (code) slide.code = { lang: slide.code?.lang, text: code.join('\n') };
  if (quote && !slide.quote) slide.quote = { text: quote.join(' ') };
  if (notes) {
    const text = trimBlank(notes).join('\n').trim();
    if (text) slide.notes = text;
  }
  return slide;
}
