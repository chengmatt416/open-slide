import { useEffect, useState, useSyncExternalStore } from 'react';
import { editable } from './runtime';
import { type DeckSpeakers, EMPTY_SPEAKERS, normalizeSpeakers, remapPages } from './speakers';

export type SpeakerStatus =
  | { kind: 'idle' | 'saving' | 'saved' }
  | { kind: 'error'; message: string };
type State = { deck: DeckSpeakers; loaded: boolean; status: SpeakerStatus };

const SAVE_DELAY_MS = 500;

async function readSpeakers(slideId: string): Promise<DeckSpeakers> {
  if (!editable) return EMPTY_SPEAKERS;
  const res = await fetch(`/__speakers?slideId=${encodeURIComponent(slideId)}`);
  return res.ok ? normalizeSpeakers(await res.json()) : EMPTY_SPEAKERS;
}

class SpeakerStore {
  state: State = { deck: EMPTY_SPEAKERS, loaded: false, status: { kind: 'idle' } };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;
  private saving: Promise<void> = Promise.resolve();

  constructor(private slideId: string) {
    void this.load();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private async load() {
    try {
      const deck = await readSpeakers(this.slideId);
      if (!this.dirty) this.set({ deck });
    } catch {}
    this.set({ loaded: true });
  }

  update(change: (deck: DeckSpeakers) => DeckSpeakers) {
    this.dirty = true;
    this.set({ deck: change(this.state.deck), status: { kind: 'saving' } });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  // Saved right away: the page change it follows is already on disk.
  remap(order: number[]) {
    if (Object.keys(this.state.deck.pages).length === 0) return;
    this.update((deck) => remapPages(deck, order));
    return this.flush();
  }

  flush() {
    clearTimeout(this.timer);
    if (!this.dirty) return this.saving;
    this.dirty = false;
    const body = JSON.stringify({ slideId: this.slideId, ...this.state.deck });
    this.saving = this.saving.then(async () => {
      try {
        const res = await fetch('/__speakers', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body,
        });
        if (!res.ok) {
          const error = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(error.error ?? `HTTP ${res.status}`);
        }
        if (!this.dirty) this.set({ status: { kind: 'saved' } });
      } catch (err) {
        this.set({ status: { kind: 'error', message: String((err as Error).message ?? err) } });
      }
    });
    return this.saving;
  }
}

const stores = new Map<string, SpeakerStore>();
function storeOf(slideId: string) {
  let store = stores.get(slideId);
  if (!store) {
    store = new SpeakerStore(slideId);
    stores.set(slideId, store);
  }
  return store;
}

export function useSpeakers(slideId: string) {
  const store = storeOf(slideId);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return { ...state, update: store.update.bind(store), flush: store.flush.bind(store) };
}

// Pages carry their speakers along when they are reordered, duplicated or deleted.
export function remapSpeakerPages(slideId: string, order: number[]) {
  stores.get(slideId)?.remap(order);
}

// Read-only view for the presenter window, which is usually opened next to
// the editor: it re-reads whenever the window regains focus.
export function useDeckSpeakers(slideId: string): DeckSpeakers {
  const [deck, setDeck] = useState(EMPTY_SPEAKERS);
  useEffect(() => {
    let current = true;
    const refresh = () =>
      void readSpeakers(slideId)
        .then((next) => {
          if (current) setDeck(next);
        })
        .catch(() => {});
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      window.removeEventListener('focus', refresh);
    };
  }, [slideId]);
  return deck;
}
