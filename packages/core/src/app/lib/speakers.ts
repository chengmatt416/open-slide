import type { PresenterPlan } from './live-room';

export type Speaker = { id: string; name: string };
export type PageSpeaker = { speaker: string; priority: number; notes?: string };
export const AUDIENCE_LANGUAGES = ['en', 'zh-TW', 'zh-CN', 'ja', 'es'] as const;
export type AudienceLanguage = (typeof AUDIENCE_LANGUAGES)[number];
export const QR_PLACES = [
  'top-left',
  'top-right',
  'center',
  'bottom-left',
  'bottom-right',
] as const;
export type QrPlace = (typeof QR_PLACES)[number];
export const QR_SIZES = ['sm', 'md', 'lg'] as const;
export const QR_THEMES = ['light', 'dark', 'accent'] as const;

/** How the audience QR looks on the projected screen, and the language its page opens in. */
export type AudienceQr = {
  place: QrPlace;
  size: (typeof QR_SIZES)[number];
  theme: (typeof QR_THEMES)[number];
  /** Languages the caption is printed in, top to bottom. */
  captions: AudienceLanguage[];
  /** Replaces the printed captions when set. */
  text?: string;
  /** The language the audience page opens in; unset follows each phone. */
  lang?: AudienceLanguage;
};

export const DEFAULT_AUDIENCE: AudienceQr = {
  place: 'top-right',
  size: 'md',
  theme: 'light',
  captions: [],
};

export type DeckSpeakers = {
  speakers: Speaker[];
  pages: Record<number, PageSpeaker[]>;
  audience?: AudienceQr;
};

export const EMPTY_SPEAKERS: DeckSpeakers = { speakers: [], pages: {} };
export const MAX_SPEAKERS = 24;
export const NOTE_LIMIT = 4000;
const NOTES_BUDGET = 200000;
const MAX_PAGES = 10000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback;

export function normalizeAudience(raw: unknown): AudienceQr | undefined {
  if (!isRecord(raw)) return undefined;
  const captions = Array.isArray(raw.captions)
    ? [...new Set(raw.captions)].filter((c): c is AudienceLanguage =>
        AUDIENCE_LANGUAGES.includes(c as AudienceLanguage),
      )
    : [];
  const audience: AudienceQr = {
    place: oneOf(QR_PLACES, raw.place, DEFAULT_AUDIENCE.place),
    size: oneOf(QR_SIZES, raw.size, DEFAULT_AUDIENCE.size),
    theme: oneOf(QR_THEMES, raw.theme, DEFAULT_AUDIENCE.theme),
    captions,
  };
  if (typeof raw.text === 'string' && raw.text.trim())
    audience.text = raw.text.trim().slice(0, 120);
  if (AUDIENCE_LANGUAGES.includes(raw.lang as AudienceLanguage))
    audience.lang = raw.lang as AudienceLanguage;
  return audience;
}

/** Nothing worth keeping: no speakers and the audience QR as it comes. */
export function isEmptySpeakers(deck: DeckSpeakers): boolean {
  const a = deck.audience;
  return (
    deck.speakers.length === 0 &&
    (!a ||
      (a.place === DEFAULT_AUDIENCE.place &&
        a.size === DEFAULT_AUDIENCE.size &&
        a.theme === DEFAULT_AUDIENCE.theme &&
        a.captions.length === 0 &&
        !a.text &&
        !a.lang))
  );
}

export function normalizeSpeakers(raw: unknown): DeckSpeakers {
  if (!isRecord(raw)) return { speakers: [], pages: {} };
  const speakers: Speaker[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const item of Array.isArray(raw.speakers) ? raw.speakers : []) {
    if (speakers.length >= MAX_SPEAKERS || !isRecord(item)) continue;
    const { id, name } = item;
    if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || typeof name !== 'string') continue;
    const clean = name.trim().slice(0, 40);
    if (!clean || ids.has(id) || names.has(clean)) continue;
    ids.add(id);
    names.add(clean);
    speakers.push({ id, name: clean });
  }
  const pages: Record<number, PageSpeaker[]> = {};
  let budget = NOTES_BUDGET;
  for (const [key, list] of Object.entries(isRecord(raw.pages) ? raw.pages : {})) {
    if (!/^\d+$/.test(key) || Number(key) >= MAX_PAGES || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    const entries: PageSpeaker[] = [];
    for (const entry of list) {
      if (!isRecord(entry) || typeof entry.speaker !== 'string') continue;
      if (!ids.has(entry.speaker) || seen.has(entry.speaker)) continue;
      seen.add(entry.speaker);
      const priority =
        typeof entry.priority === 'number' && Number.isInteger(entry.priority)
          ? Math.min(99, Math.max(1, entry.priority))
          : 1;
      const next: PageSpeaker = { speaker: entry.speaker, priority };
      if (typeof entry.notes === 'string' && entry.notes.trim()) {
        const notes = entry.notes.slice(0, NOTE_LIMIT);
        if (notes.length <= budget) {
          budget -= notes.length;
          next.notes = notes;
        }
      }
      entries.push(next);
    }
    if (entries.length) pages[Number(key)] = entries;
  }
  const audience = normalizeAudience(raw.audience);
  return audience ? { speakers, pages, audience } : { speakers, pages };
}

export function newSpeakerId() {
  return `s${Math.random().toString(36).slice(2, 10)}`;
}

export function speakersOnPage(deck: DeckSpeakers, index: number) {
  const byId = new Map(deck.speakers.map((s) => [s.id, s]));
  return (deck.pages[index] ?? []).flatMap((entry) => {
    const speaker = byId.get(entry.speaker);
    return speaker ? [{ ...entry, name: speaker.name }] : [];
  });
}

export function toPlan(deck: DeckSpeakers, pageCount: number): PresenterPlan[] {
  return deck.speakers.map(({ id, name }) => {
    const plan: PresenterPlan = { name, priorities: {}, notes: {} };
    for (const [key, entries] of Object.entries(deck.pages)) {
      const page = Number(key);
      if (page >= pageCount) continue;
      const entry = entries.find((e) => e.speaker === id);
      if (!entry) continue;
      plan.priorities[page] = entry.priority;
      if (entry.notes) plan.notes[page] = entry.notes;
    }
    return plan;
  });
}

// `order[i]` is the original page index that lands at new position `i`; a
// duplicated page appears twice, a new one as -1 and a deleted one not at all.
export function remapPages(deck: DeckSpeakers, order: number[]): DeckSpeakers {
  const pages: Record<number, PageSpeaker[]> = {};
  order.forEach((from, to) => {
    const entries = deck.pages[from];
    if (from >= 0 && entries?.length) pages[to] = entries.map((entry) => ({ ...entry }));
  });
  return { ...deck, pages };
}

export function setPageSpeakers(
  deck: DeckSpeakers,
  index: number,
  entries: PageSpeaker[],
): DeckSpeakers {
  const pages = { ...deck.pages };
  if (entries.length) pages[index] = entries;
  else delete pages[index];
  return { ...deck, pages };
}

export function removeSpeaker(deck: DeckSpeakers, id: string): DeckSpeakers {
  const pages: Record<number, PageSpeaker[]> = {};
  for (const [key, entries] of Object.entries(deck.pages)) {
    const kept = entries.filter((entry) => entry.speaker !== id);
    if (kept.length) pages[Number(key)] = kept;
  }
  return { ...deck, speakers: deck.speakers.filter((s) => s.id !== id), pages };
}
