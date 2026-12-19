import { useSyncExternalStore } from 'react';
import { getAuthHeaders } from '@/components/auth/auth-context';
import { type DeckSpeakers, EMPTY_SPEAKERS, normalizeSpeakers, remapPages } from './speakers';

export type SpeakerStatus =
  | { kind: 'idle' | 'saving' | 'saved' }
  | { kind: 'error'; message: string };
type State = { deck: DeckSpeakers; loaded: boolean; status: SpeakerStatus };

const SAVE_DELAY_MS = 500;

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
      const res = await fetch(`/__speakers?slideId=${encodeURIComponent(this.slideId)}`);
      if (res.ok && !this.dirty) this.set({ deck: normalizeSpeakers(await res.json()) });
    } catch {}
    this.set({ loaded: true });
  }

  update(change: (deck: DeckSpeakers) => DeckSpeakers) {
    this.dirty = true;
    this.set({ deck: change(this.state.deck), status: { kind: 'saving' } });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  remap(order: number[]) {
    if (Object.keys(this.state.deck.pages).length === 0) return;
    this.update((deck) => remapPages(deck, order));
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
          headers: getAuthHeaders({ 'content-type': 'application/json' }),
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

export function remapSpeakerPages(slideId: string, order: number[]) {
  storeOf(slideId).remap(order);
}

export async function fetchSpeakers(slideId: string): Promise<DeckSpeakers> {
  const store = stores.get(slideId);
  if (store)
    await Promise.race([store.flush(), new Promise((resolve) => setTimeout(resolve, 4000))]);
  try {
    const res = await fetch(`/__speakers?slideId=${encodeURIComponent(slideId)}`, {
      signal: AbortSignal.timeout(6000),
    });
    return res.ok ? normalizeSpeakers(await res.json()) : EMPTY_SPEAKERS;
  } catch {
    return EMPTY_SPEAKERS;
  }
}
