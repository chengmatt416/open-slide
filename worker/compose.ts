import {
  applyOutline,
  type ComposeCard,
  type ComposeSettings,
  composeDeck,
  type OutlineCard,
} from '../packages/core/src/app/lib/compose/compose';
import { splitOutline } from '../packages/core/src/app/lib/compose/markdown';
import { DEFAULT_MOTION } from '../packages/core/src/app/lib/compose/motion';
import {
  type ComposeLength,
  copyBook,
  STORYLINES,
  storyline,
  storylineOutline,
} from '../packages/core/src/app/lib/compose/storylines';
import { COMPOSE_THEMES, composeTheme } from '../packages/core/src/app/lib/compose/themes';
import { MOTION_STYLE_IDS } from '../packages/core/src/app/lib/motion/styles';
import { getSlide, kvGet, kvPut, saveSlide } from './storage';
import type { Env, SlideDeck } from './types';

const MAX_CARDS = 60;
const MAX_CARD_CHARS = 8000;
const LOCALES = ['en', 'zh-TW', 'zh-CN', 'ja', 'es'];
const LENGTHS: ComposeLength[] = ['short', 'standard', 'long'];

export const DEFAULT_AI_MODEL = 'z-ai/glm-5.3-flash';
const DEFAULT_AI_DAILY_LIMIT = 30;

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export function normalizeSettings(input: unknown): ComposeSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const line = storyline(raw.useCase);
  const motion = (raw.motion ?? {}) as Record<string, unknown>;
  const defaults = line ? { theme: line.theme, style: line.motion } : { theme: 'midnight', style: DEFAULT_MOTION.style };
  return {
    useCase: line?.id ?? 'blank',
    theme: COMPOSE_THEMES.some((t) => t.id === raw.theme) ? raw.theme : defaults.theme,
    motion: {
      style: pick(motion.style, [...MOTION_STYLE_IDS, 'none'] as const, defaults.style),
      pacing: pick(motion.pacing, ['relaxed', 'balanced', 'brisk'] as const, 'balanced'),
      reveal: pick(motion.reveal, ['auto', 'click'] as const, 'auto'),
    },
    length: pick(raw.length, LENGTHS, 'standard'),
    locale: pick(raw.locale, LOCALES, 'en'),
  };
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

function readCards(input: unknown): ComposeCard[] | null {
  if (!Array.isArray(input)) return null;
  return input
    .slice(0, MAX_CARDS)
    .map((card) => ({
      markdown: text(typeof card === 'string' ? card : card?.markdown, MAX_CARD_CHARS),
      sample: typeof card === 'object' && card?.sample === true,
    }))
    .filter((card) => card.markdown.trim());
}

function slugFor(title: string, id?: string): string {
  const slug = (id || title)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || `deck-${Date.now().toString(36)}`;
}

/**
 * Creates a deck from the composer: a storyline (or the cards the user wrote),
 * a theme and a motion style. Without `cards` the storyline's example slides
 * are used and marked as sample text.
 */
export async function composeSlide(env: Env, ownerEmail: string, body: any): Promise<SlideDeck> {
  const title = text(body?.title, 200).trim() || 'Untitled Presentation';
  const settings = normalizeSettings(body?.compose);
  const details = { title, subtitle: text(body?.subtitle, 300), author: text(body?.author, 200) };
  const cards =
    readCards(body?.cards) ??
    (typeof body?.outline === 'string'
      ? splitOutline(text(body.outline, MAX_CARDS * MAX_CARD_CHARS)).map((markdown) => ({ markdown }))
      : storylineOutline(settings.useCase, settings.locale, settings.length, details).map((markdown, i) => ({
          markdown,
          sample: i > 0,
        })));
  if (!cards.length) cards.push({ markdown: `# ${title}` });

  const base = slugFor(title, typeof body?.id === 'string' ? body.id : undefined);
  let slideId = base;
  while (await getSlide(env, slideId)) slideId = `${base}-${crypto.randomUUID().slice(0, 4)}`;

  const composed = composeDeck(settings, cards);
  const now = new Date().toISOString();
  const deck: SlideDeck = {
    id: slideId,
    meta: { id: slideId, title, createdAt: now, updatedAt: now, theme: settings.theme, ownerEmail },
    ...composed,
  } as SlideDeck;
  await saveSlide(env, deck, ownerEmail);
  return deck;
}

export async function saveOutline(env: Env, slideId: string, body: any): Promise<SlideDeck> {
  const deck = await getSlide(env, slideId);
  if (!deck) throw new Error('Slide not found');
  if (deck.renderMode === 'compiled') throw new Error('This presentation is written in code; edit its slides directly.');
  if (!Array.isArray(body?.cards)) throw new Error('cards must be an array');
  const cards: OutlineCard[] = body.cards.slice(0, MAX_CARDS).map((card: any) => ({
    key: typeof card?.key === 'string' ? card.key : undefined,
    markdown: typeof card?.markdown === 'string' ? card.markdown.slice(0, MAX_CARD_CHARS) : undefined,
    sample: card?.sample === true,
  }));
  if (!cards.length) throw new Error('A presentation needs at least one slide');
  deck.pages = applyOutline(deck, cards);
  deck.notes = deck.pages.map((p) => p.notes);
  await saveSlide(env, deck);
  return deck;
}

function todayKey(email: string): string {
  return `compose-ai:${email.toLowerCase()}:${new Date().toISOString().slice(0, 10)}`;
}

export function aiLimit(env: Env): number {
  const n = Number(env.COMPOSE_AI_DAILY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_AI_DAILY_LIMIT;
}

export async function composeStatus(env: Env, email: string) {
  const used = Number((await kvGet(env, todayKey(email))) ?? 0) || 0;
  const limit = aiLimit(env);
  return { ai: Boolean(env.OPENROUTER_API_KEY), limit, remaining: Math.max(0, limit - used) };
}

const LANGUAGE: Record<string, string> = {
  en: 'English',
  'zh-TW': 'Traditional Chinese (Taiwan)',
  'zh-CN': 'Simplified Chinese',
  ja: 'Japanese',
  es: 'Spanish',
};

const FORMAT = `Write the outline in this Markdown format and nothing else:
- Every slide starts with "# Title". Put {cover}, {section}, {statement}, {bullets}, {stat}, {columns}, {cards}, {timeline}, {quote} or {code} after a title only when the slide must use that layout.
- A plain line under the title is its subtitle or supporting sentence.
- "- item" lines are points. Write "- Name: one-line description" for 2 to 6 items that should become cards.
- A line that starts with a number, like "42% — what it measures", becomes a big number. Two to four such lines become a row of numbers.
- Dated or numbered steps, like "- Q1: Launch — what happens" or "- Step 1: Plan — what happens", become a timeline.
- "## Heading" groups with "- item" lines under them become columns (two groups) or cards (three or four).
- "> quote" followed by "— Name, Role" is a quote slide.
- A fenced code block is a code slide.
- "Notes: ..." at the end of a slide is what the speaker says; put detail there instead of on the slide.
Keep every slide short: a title under 60 characters, at most 6 points of under 90 characters each.`;

function draftPrompt(settings: ComposeSettings, body: any) {
  const line = storyline(settings.useCase);
  const book = copyBook(settings.locale);
  const sample = storylineOutline(settings.useCase, settings.locale, settings.length, {
    title: text(body?.title, 200) || book.storylines[line?.id ?? 'pitch']?.name || 'Presentation',
    subtitle: text(body?.subtitle, 300),
    author: text(body?.author, 200),
  });
  const kind = line ? book.storylines[line.id].name : 'presentation';
  const system = `You are a presentation writer. You turn a brief into a clear, persuasive slide outline. ${FORMAT}
Do not invent facts, names or figures. When the brief has no number for a slide that needs one, write a placeholder number such as 00% and say what to measure.
Write in ${LANGUAGE[settings.locale] ?? 'English'}. Reply with the outline only, no preamble and no code fence around it.`;
  const user = `Kind of presentation: ${kind}.
Title: ${text(body?.title, 200) || '(choose one)'}
${body?.subtitle ? `Subtitle: ${text(body.subtitle, 300)}\n` : ''}${body?.author ? `Presenter: ${text(body.author, 200)}\n` : ''}Length: about ${sample.length} slides.

Brief:
${text(body?.brief, 6000)}

Follow the structure of this example outline, replacing its placeholder text with real content from the brief. Add, drop or merge slides when the brief calls for it.

${sample.join('\n---\n')}`;
  return { system, user };
}

const stripFence = (markdown: string) =>
  markdown
    .trim()
    .replace(/^```(?:markdown|md)?\s*\n/i, '')
    .replace(/\n```\s*$/, '')
    .trim();

export async function draftOutline(env: Env, email: string, body: any): Promise<{ markdown: string; remaining: number }> {
  if (!env.OPENROUTER_API_KEY) throw Object.assign(new Error('AI drafting is not set up on this server'), { status: 503 });
  if (!text(body?.brief, 6000).trim()) throw Object.assign(new Error('Describe what the presentation is about'), { status: 400 });
  const key = todayKey(email);
  const used = Number((await kvGet(env, key)) ?? 0) || 0;
  const limit = aiLimit(env);
  if (used >= limit) throw Object.assign(new Error('You have used today’s AI drafts. Try again tomorrow.'), { status: 429 });

  const settings = normalizeSettings(body?.compose);
  const { system, user } = draftPrompt(settings, body);
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.OPENROUTER_MODEL || DEFAULT_AI_MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.5,
      max_tokens: 6000,
    }),
  });
  if (!res.ok) {
    console.error('openrouter draft failed', res.status, (await res.text().catch(() => '')).slice(0, 300));
    throw Object.assign(new Error('The AI service did not answer. Try again in a moment.'), { status: 502 });
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const markdown = stripFence(data.choices?.[0]?.message?.content ?? '');
  if (!splitOutline(markdown).length) throw Object.assign(new Error('The AI returned an empty outline. Try again.'), { status: 502 });
  if (env.OPENSLIDE_KV) await env.OPENSLIDE_KV.put(key, String(used + 1), { expirationTtl: 60 * 60 * 36 });
  else await kvPut(env, key, String(used + 1));
  return { markdown, remaining: Math.max(0, limit - used - 1) };
}

export function listStorylines(locale: string | undefined) {
  const book = copyBook(locale);
  return STORYLINES.map((line) => ({
    id: line.id,
    group: book.groups[line.group],
    name: book.storylines[line.id].name,
    description: book.storylines[line.id].desc,
    suggestedTheme: line.theme,
    suggestedMotion: line.motion,
    slides: { short: storylineOutline(line.id, locale, 'short', { title: '' }).length, standard: storylineOutline(line.id, locale, 'standard', { title: '' }).length, long: storylineOutline(line.id, locale, 'long', { title: '' }).length },
  }));
}

export function listComposeThemes() {
  return COMPOSE_THEMES.map((t) => ({ id: t.id, name: t.name, mode: t.mode, palette: t.design.palette }));
}

export { composeTheme };
