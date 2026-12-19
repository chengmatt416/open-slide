import {
  slideCreatedAt as createdAt,
  slideIds as ids,
  loadSlide as load,
  slideThemes as themes,
} from 'virtual:open-slide/slides';
import { getAuthHeaders } from '@/components/auth/auth-context';
import { isChunkLoadError, tryReloadForChunkError } from './chunk-reload';
import { evaluateCompiledSlide } from './compiled-slide';
import { renderDynamicDeck } from './dynamic-slide';
import type { DesignSystem, SlideDeck, SlideModule } from './sdk';

export const slideIds: string[] = ids;
export const slideThemes: Record<string, string> = themes;
export const slideCreatedAt: Record<string, number> = createdAt;

export function slidesByTheme(themeId: string): string[] {
  return slideIds.filter((id) => slideThemes[id] === themeId);
}

export async function resolveDeckModule(
  deck: SlideDeck,
  options?: { stripNotes?: boolean },
): Promise<SlideModule> {
  if (deck.renderMode === 'compiled' && deck.bundle) {
    return evaluateCompiledSlide(deck, { stripNotes: options?.stripNotes });
  }
  const templateId =
    deck.template ||
    deck.meta?.template ||
    (deck.meta?.theme && slideIds.includes(deck.meta.theme) ? deck.meta.theme : undefined);
  if (templateId && slideIds.includes(templateId) && deck.renderMode !== 'generic') {
    try {
      const baseModule = await load(templateId);
      return {
        ...baseModule,
        meta: {
          ...baseModule.meta,
          ...deck.meta,
        },
        design: deck.design || baseModule.design,
        notes: options?.stripNotes ? undefined : deck.notes || baseModule.notes,
      };
    } catch {
      // Fall back to dynamic deck
    }
  }
  const mod = renderDynamicDeck(deck);
  return options?.stripNotes ? { ...mod, notes: undefined } : mod;
}

export async function loadSlide(id: string): Promise<SlideModule> {
  try {
    const res = await fetch(`/api/slides/${encodeURIComponent(id)}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const deck = (await res.json()) as SlideDeck;
      return await resolveDeckModule(deck);
    }
  } catch {
    // Fall through to bundled slides
  }

  try {
    return await load(id);
  } catch (err) {
    tryReloadForChunkError(err);
    throw isChunkLoadError(err) ? err : new Error(`Slide not found: ${id}`);
  }
}

type SharedSlidePayload = {
  slideId: string;
  slide: SlideDeck | null;
  bundled?: boolean;
  designOverride?: DesignSystem;
};

export async function loadSharedSlide(
  shareToken: string,
): Promise<{ slideId: string; module: SlideModule }> {
  const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || 'Shared presentation unavailable');
  }
  const data = (await res.json()) as SharedSlidePayload;
  if (data.slide) {
    return {
      slideId: data.slideId,
      module: await resolveDeckModule(data.slide, { stripNotes: true }),
    };
  }
  let baseModule: SlideModule;
  try {
    baseModule = await load(data.slideId);
  } catch (err) {
    tryReloadForChunkError(err);
    throw err;
  }
  return {
    slideId: data.slideId,
    module: {
      ...baseModule,
      design: data.designOverride || baseModule.design,
      notes: undefined,
    },
  };
}

export function changedSlideIds(data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const ids = (data as { slideIds?: unknown }).slideIds;
  return Array.isArray(ids) ? (ids as string[]) : [];
}

export function slideChangeIncludes(data: unknown, slideId: string): boolean {
  return changedSlideIds(data).includes(slideId);
}
