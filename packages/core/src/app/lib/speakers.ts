export type Speaker = { id: string; name: string };

import { PRIORITY_MAX, type PresenterPlan } from './live-room';

// priority: during a live session the highest-priority speaker on a page
// controls it, and equal priorities share control. Missing means 1.
export type PageSpeaker = { speaker: string; priority?: number; notes?: string };
export type DeckSpeakers = {
  speakers: Speaker[];
  pages: Record<number, PageSpeaker[]>;
};

export const EMPTY_SPEAKERS: DeckSpeakers = { speakers: [], pages: {} };
export const MAX_SPEAKERS = 24;
export const NOTE_LIMIT = 4000;
const NOTES_BUDGET = 200000;
const MAX_PAGES = 10000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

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
      const next: PageSpeaker = { speaker: entry.speaker };
      if (
        typeof entry.priority === 'number' &&
        Number.isInteger(entry.priority) &&
        entry.priority > 1
      )
        next.priority = Math.min(PRIORITY_MAX, entry.priority);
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
  return { speakers, pages };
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

// `order[i]` is the original page index that lands at new position `i`; a
// duplicated page appears twice, a new one as -1 and a deleted one not at all.
export function remapPages(deck: DeckSpeakers, order: number[]): DeckSpeakers {
  const pages: Record<number, PageSpeaker[]> = {};
  order.forEach((from, to) => {
    const entries = deck.pages[from];
    if (from >= 0 && entries?.length) pages[to] = entries.map((entry) => ({ ...entry }));
  });
  return { speakers: deck.speakers, pages };
}

export function setPageSpeakers(
  deck: DeckSpeakers,
  index: number,
  entries: PageSpeaker[],
): DeckSpeakers {
  const pages = { ...deck.pages };
  if (entries.length) pages[index] = entries;
  else delete pages[index];
  return { speakers: deck.speakers, pages };
}

export function removeSpeaker(deck: DeckSpeakers, id: string): DeckSpeakers {
  const pages: Record<number, PageSpeaker[]> = {};
  for (const [key, entries] of Object.entries(deck.pages)) {
    const kept = entries.filter((entry) => entry.speaker !== id);
    if (kept.length) pages[Number(key)] = kept;
  }
  return { speakers: deck.speakers.filter((s) => s.id !== id), pages };
}

export const priorityOf = (entry: PageSpeaker) => entry.priority ?? 1;

export function toPlan(deck: DeckSpeakers, pageCount: number): PresenterPlan[] {
  return deck.speakers.map(({ id, name }) => {
    const plan: PresenterPlan = { name, priorities: {}, notes: {} };
    for (const [key, entries] of Object.entries(deck.pages)) {
      const page = Number(key);
      const entry = entries.find((e) => e.speaker === id);
      if (page >= pageCount || !entry) continue;
      plan.priorities[page] = priorityOf(entry);
      if (entry.notes) plan.notes[page] = entry.notes;
    }
    return plan;
  });
}
