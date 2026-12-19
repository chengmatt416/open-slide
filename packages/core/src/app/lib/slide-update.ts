import type { SlideDeck } from './sdk';

export function publishSlideUpdate(body: { slide?: SlideDeck }) {
  if (body.slide) {
    window.dispatchEvent(new CustomEvent('open-slide:compiled-update', { detail: body.slide }));
  }
}

export const SLIDE_EDITED_EVENT = 'open-slide:slide-edited';

/** Tells views that read a deck from the server (the outline) that it changed without a new copy. */
export function announceSlideEdited(slideId: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SLIDE_EDITED_EVENT, { detail: slideId }));
}
