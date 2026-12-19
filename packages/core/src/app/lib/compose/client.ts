import { getAuthHeaders } from '@/components/auth/auth-context';
import type { SlideDeck } from '../sdk';
import type { ComposeCard, ComposeSettings, OutlineCard } from './compose';

export type CreateDeckParams = {
  title: string;
  subtitle?: string;
  author?: string;
  compose?: ComposeSettings;
  cards?: ComposeCard[];
};

export type ComposeStatus = { ai: boolean; limit: number; remaining: number };

export class ComposeRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: getAuthHeaders(
      body === undefined ? undefined : { 'content-type': 'application/json' },
    ),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok)
    throw new ComposeRequestError(data.error || `${method} ${path} ${res.status}`, res.status);
  return data;
}

export async function fetchComposeStatus(): Promise<ComposeStatus> {
  try {
    return await call<ComposeStatus>('GET', '/api/compose/status');
  } catch {
    return { ai: false, limit: 0, remaining: 0 };
  }
}

export function draftOutline(body: {
  brief: string;
  title?: string;
  subtitle?: string;
  author?: string;
  compose: ComposeSettings;
}): Promise<{ markdown: string; remaining: number }> {
  return call('POST', '/api/compose/draft', body);
}

export async function fetchDeck(slideId: string): Promise<SlideDeck | null> {
  try {
    const res = await fetch(`/api/slides/${encodeURIComponent(slideId)}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json'))
      return null;
    return (await res.json()) as SlideDeck;
  } catch {
    return null;
  }
}

export async function saveOutline(slideId: string, cards: OutlineCard[]): Promise<SlideDeck> {
  const body = await call<{ slide: SlideDeck }>(
    'PUT',
    `/__slides/${encodeURIComponent(slideId)}/outline`,
    {
      cards,
    },
  );
  return body.slide;
}
