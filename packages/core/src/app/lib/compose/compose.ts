import type { SlideDeck, SlidePage } from '../sdk';
import { autoLayout, CONTENT_FIELDS, isTextLayout, pageToMarkdown, toContent } from './layout';
import { parseSlide, type TextLayout } from './markdown';
import { type ComposeMotion, DEFAULT_MOTION, deckTransition, planPageMotion } from './motion';
import type { ComposeLength } from './storylines';
import { composeTheme } from './themes';

export type ComposeSettings = {
  useCase: string;
  theme: string;
  motion: ComposeMotion;
  length: ComposeLength;
  locale: string;
};

export type DeckComposer = ComposeSettings & { version: 1 };

export type ComposeCard = { markdown: string; sample?: boolean };

/** One slide as the outline editor sends it back; no `markdown` means keep the page as it is. */
export type OutlineCard = { key?: string; markdown?: string; sample?: boolean };

export function newPageId(): string {
  return `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export const pageKey = (page: SlidePage, index: number) => page.id ?? `#${index}`;

const shortItems = (items: string[]) =>
  items.length >= 3 && items.length <= 4 && items.every((i) => i.length <= 64);

function vary(layouts: TextLayout[], hinted: boolean[], itemsOf: string[][]): TextLayout[] {
  const out = [...layouts];
  for (let i = 2; i < out.length; i++) {
    if (hinted[i] || out[i] !== 'headline-bullets') continue;
    if (
      out[i - 1] === 'headline-bullets' &&
      out[i - 2] === 'headline-bullets' &&
      shortItems(itemsOf[i])
    )
      out[i] = 'cards-grid';
  }
  return out;
}

export function composePages(
  cards: ComposeCard[],
  motion: ComposeMotion = DEFAULT_MOTION,
): SlidePage[] {
  const slides = cards.map((c) => parseSlide(c.markdown));
  const layouts = vary(
    slides.map((s, i) => autoLayout(s, i)),
    slides.map((s) => Boolean(s.hint)),
    slides.map((s) => s.items),
  );
  const pages = slides.map((slide, i): SlidePage => {
    const page: SlidePage = { id: newPageId(), ...toContent(slide, layouts[i]) };
    if (cards[i].sample) page.sample = true;
    return page;
  });
  return withMotion(pages, motion);
}

function withMotion(pages: SlidePage[], motion: ComposeMotion): SlidePage[] {
  return pages.map((page, i) => {
    const animations = planPageMotion(page, i, pages.length, motion);
    return animations ? { ...page, animations } : page;
  });
}

export type ComposedDeck = Pick<
  SlideDeck,
  'design' | 'fontUrl' | 'transition' | 'renderMode' | 'pages' | 'notes' | 'composer'
>;

export function composeDeck(settings: ComposeSettings, cards: ComposeCard[]): ComposedDeck {
  const theme = composeTheme(settings.theme);
  const pages = composePages(cards, settings.motion);
  return {
    design: structuredClone(theme.design),
    fontUrl: theme.fontUrl,
    transition: deckTransition(settings.motion),
    renderMode: 'generic',
    composer: { ...settings, theme: theme.id, version: 1 },
    pages,
    notes: pages.map((p) => p.notes),
  };
}

/** Re-applies a theme and motion style to an existing composed deck, keeping its content. */
export function restyleDeck(
  deck: Pick<SlideDeck, 'pages' | 'composer'>,
  changes: { theme?: string; motion?: ComposeMotion },
): Partial<SlideDeck> {
  const composer = deck.composer;
  const out: Partial<SlideDeck> = {};
  if (changes.theme) {
    const theme = composeTheme(changes.theme);
    out.design = structuredClone(theme.design);
    out.fontUrl = theme.fontUrl;
  }
  if (changes.motion) {
    out.transition = deckTransition(changes.motion);
    out.pages = deck.pages.map((page, i) => {
      if (!isTextLayout(page.layout)) return page;
      const { animations: _, ...rest } = page;
      const animations = planPageMotion(
        rest,
        i,
        deck.pages.length,
        changes.motion as ComposeMotion,
      );
      return animations ? { ...rest, animations } : rest;
    });
  }
  if (composer)
    out.composer = {
      ...composer,
      ...(changes.theme ? { theme: changes.theme } : {}),
      ...(changes.motion ? { motion: changes.motion } : {}),
    };
  return out;
}

export type OutlineEntry = {
  key: string;
  /** `null` when the page uses a layout the outline can't express. */
  markdown: string | null;
  layout: string;
  title: string;
  sample: boolean;
};

export function outlineOf(deck: Pick<SlideDeck, 'pages' | 'notes'>): OutlineEntry[] {
  return (deck.pages ?? []).map((page, i) => ({
    key: pageKey(page, i),
    markdown: pageToMarkdown(page, i, deck.notes?.[i] ?? page.notes),
    layout: page.layout ?? 'cover',
    title: page.title ?? page.name ?? '',
    sample: Boolean(page.sample),
  }));
}

function withoutContent(page: SlidePage): SlidePage {
  const rest: SlidePage = { ...page };
  for (const field of CONTENT_FIELDS) delete rest[field];
  return rest;
}

const sameAnimations = (a?: Record<string, string>, b?: Record<string, string>) =>
  JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/**
 * Rebuilds a deck's pages from an edited outline. Pages keep their identity by
 * key, and everything the outline doesn't own (styles, transitions, hand-made
 * animations) survives; animations still matching the deck's motion style are
 * replanned so new items move like their neighbours.
 */
export function applyOutline(
  deck: Pick<SlideDeck, 'pages' | 'notes' | 'composer'>,
  cards: OutlineCard[],
): SlidePage[] {
  const pages = deck.pages ?? [];
  const byKey = new Map(pages.map((page, index) => [pageKey(page, index), { page, index }]));
  const motion = deck.composer?.motion;
  const kept = cards.filter(
    (card) => card.markdown !== undefined || (card.key && byKey.has(card.key)),
  );
  return kept.map((card, i) => {
    const hit = card.key ? byKey.get(card.key) : undefined;
    if (card.markdown === undefined && hit) {
      const note = deck.notes?.[hit.index] ?? undefined;
      const page = { ...hit.page, id: hit.page.id ?? newPageId() };
      return note !== undefined && note !== page.notes ? { ...page, notes: note } : page;
    }
    const slide = parseSlide(card.markdown ?? '');
    const content = toContent(slide, autoLayout(slide, i));
    const base = hit?.page;
    const page: SlidePage = {
      ...(base ? withoutContent(base) : {}),
      ...content,
      id: base?.id ?? newPageId(),
    };
    if (card.sample) page.sample = true;
    if (motion && motion.style !== 'none') {
      const planned =
        base && hit ? planPageMotion(base, hit.index, pages.length, motion) : undefined;
      if (!base?.animations || sameAnimations(base.animations, planned)) {
        const animations = planPageMotion(page, i, kept.length, motion);
        if (animations) page.animations = animations;
        else delete page.animations;
      }
    }
    return page;
  });
}
