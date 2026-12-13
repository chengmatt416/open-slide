import * as React from 'react';
import * as JsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import type { SlideModule } from '../sdk';
import { onHostedEvent } from '../server-events';
import { SlideCompileError, type SlideErrorInfo } from '../slide-errors';
import { type Builtins, evaluateBundle, type HostedBundle } from './modules';

type IndexEntry = { id: string; theme?: string; createdAt?: number };

// Core's public entry imports this module, so it is loaded on first use.
let builtins: Promise<Builtins> | null = null;
function loadBuiltins(): Promise<Builtins> {
  builtins ??= Promise.all([import('@open-slide/core'), import('@open-slide/core/locale')]).then(
    ([core, locale]) => ({
      react: React,
      'react/jsx-runtime': JsxRuntime,
      'react/jsx-dev-runtime': JsxRuntime,
      'react-dom': ReactDOM,
      '@open-slide/core': core,
      '@open-slide/core/locale': locale,
    }),
  );
  return builtins;
}

export function hostedUrl(path: string): string {
  return `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}__hosted/${path}`;
}

/** Fetches and runs a compiled module; `missing` is the error for a 404. */
export async function loadHostedModule<T>(path: string, missing: string): Promise<T> {
  const res = await fetch(hostedUrl(path), { cache: 'no-store' });
  if (res.status === 404) throw new Error(missing);
  const body = (await res.json().catch(() => null)) as
    | (HostedBundle & { error?: undefined })
    | { error?: Omit<SlideErrorInfo, 'kind'> | string }
    | null;
  if (!res.ok || !body || body.error) {
    const error = body?.error;
    if (error && typeof error === 'object') {
      throw new SlideCompileError({ kind: 'compile', ...error });
    }
    throw new Error(typeof error === 'string' ? error : `GET ${path} ${res.status}`);
  }
  return evaluateBundle(body as HostedBundle, await loadBuiltins()) as T;
}

const res = await fetch(hostedUrl('slides'), { cache: 'no-store' });
const index: IndexEntry[] = res.ok ? ((await res.json()) as { slides: IndexEntry[] }).slides : [];

export const slideIds: string[] = index.map((s) => s.id).sort();
export const slideThemes: Record<string, string> = Object.fromEntries(
  index.flatMap((s) => (s.theme ? [[s.id, s.theme]] : [])),
);
export const slideCreatedAt: Record<string, number> = Object.fromEntries(
  index.flatMap((s) => (s.createdAt !== undefined ? [[s.id, s.createdAt]] : [])),
);

export function loadSlide(id: string): Promise<SlideModule> {
  return loadHostedModule<SlideModule>(
    `slides/${encodeURIComponent(id)}/module`,
    `Slide not found: ${id}`,
  );
}

// Like the dev server, a changed deck or theme list reloads the page, unless
// the page is already navigating, e.g. into a deck it just created.
if (typeof window !== 'undefined' && res.ok) {
  let leaving = false;
  window.addEventListener('beforeunload', () => {
    leaving = true;
  });
  const reload = () => {
    setTimeout(() => {
      if (!leaving) window.location.reload();
    }, 250);
  };
  onHostedEvent('open-slide:slides-changed', reload);
  onHostedEvent('open-slide:themes-changed', reload);
}
