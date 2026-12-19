import { describe, expect, it } from 'vitest';
import { createDirectMcpToken, getUserFromRequest } from './auth.js';
import worker from './index.js';
import { defaultDesign, deleteSlide, saveSlide } from './storage.js';
import type { Env, SlideDeck } from './types.js';

function createMockKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, String(value));
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

function makeEnv(): Env {
  return { OPENSLIDE_KV: createMockKv() };
}

function makeDeck(id: string, ownerEmail: string): SlideDeck {
  return {
    id,
    meta: {
      id,
      title: 'Quarterly Review',
      createdAt: '2026-10-15T00:00:00.000Z',
      ownerEmail,
    },
    design: defaultDesign,
    notes: ['Private speaker note 1', 'Private speaker note 2'],
    pages: [
      { id: 'p1', layout: 'cover', title: 'Cover', notes: 'Page 1 secret note' },
      { id: 'p2', layout: 'headline-bullets', title: 'Agenda', points: ['A', 'B'] },
    ],
  };
}

const dummyCtx = {} as ExecutionContext;

describe('worker share links', () => {
  it('enforces owner auth on share management and serves sanitized slides to anonymous visitors', async () => {
    const env = makeEnv();
    const ownerEmail = 'owner@example.com';
    const otherEmail = 'other@example.com';

    await saveSlide(env, makeDeck('deck-1', ownerEmail), ownerEmail);
    const ownerAuth = await createDirectMcpToken(env, ownerEmail);
    const otherAuth = await createDirectMcpToken(env, otherEmail);

    const unauthStatus = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share'),
      env,
      dummyCtx,
    );
    expect(unauthStatus.status).toBe(401);

    const otherEnable = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share', {
        method: 'POST',
        headers: { Authorization: `Bearer ${otherAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(otherEnable.status).toBe(403);

    const initialStatus = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share', {
        headers: { Authorization: `Bearer ${ownerAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(initialStatus.status).toBe(200);
    expect(await initialStatus.json()).toEqual({
      enabled: false,
      token: null,
      url: null,
      createdAt: null,
    });

    const enableRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerAuth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }),
      env,
      dummyCtx,
    );
    expect(enableRes.status).toBe(200);
    const enabled = (await enableRes.json()) as {
      enabled: boolean;
      token: string;
      url: string;
    };
    expect(enabled.enabled).toBe(true);
    expect(enabled.token.length).toBeGreaterThan(16);
    expect(enabled.url).toBe(`https://slides.example.com/p/${enabled.token}`);

    // Share tokens must never be accepted as user auth tokens
    const authFromShareToken = await getUserFromRequest(
      new Request('https://slides.example.com/api/slides', {
        headers: { Authorization: `Bearer ${enabled.token}` },
      }),
      env,
    );
    expect(authFromShareToken).toBeNull();

    // Anonymous visitor fetches shared presentation without auth
    const visitorRes = await worker.fetch(
      new Request(`https://slides.example.com/api/share/${enabled.token}`),
      env,
      dummyCtx,
    );
    expect(visitorRes.status).toBe(200);
    expect(visitorRes.headers.get('Cache-Control')).toBe('no-store');
    const sharedPayload = (await visitorRes.json()) as {
      slideId: string;
      bundled: boolean;
      slide: SlideDeck;
    };
    expect(sharedPayload.slideId).toBe('deck-1');
    expect(sharedPayload.bundled).toBe(false);
    expect(sharedPayload.slide.meta.title).toBe('Quarterly Review');
    expect(sharedPayload.slide.meta.ownerEmail).toBeUndefined();
    expect(sharedPayload.slide.notes).toBeUndefined();
    expect(sharedPayload.slide.pages).toHaveLength(2);
    expect(sharedPayload.slide.pages[0].notes).toBeUndefined();

    // Re-enabling without regenerate preserves the same token
    const idempotentRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerAuth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ regenerate: false }),
      }),
      env,
      dummyCtx,
    );
    const idempotent = (await idempotentRes.json()) as { token: string };
    expect(idempotent.token).toBe(enabled.token);

    // Regenerating rotates the token and revokes the previous one
    const resetRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerAuth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ regenerate: true }),
      }),
      env,
      dummyCtx,
    );
    const rotated = (await resetRes.json()) as { token: string };
    expect(rotated.token).not.toBe(enabled.token);

    const oldTokenRes = await worker.fetch(
      new Request(`https://slides.example.com/api/share/${enabled.token}`),
      env,
      dummyCtx,
    );
    expect(oldTokenRes.status).toBe(404);

    const newTokenRes = await worker.fetch(
      new Request(`https://slides.example.com/api/share/${rotated.token}`),
      env,
      dummyCtx,
    );
    expect(newTokenRes.status).toBe(200);

    // Disabling revokes the link immediately
    const disableRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-1/share', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(disableRes.status).toBe(200);
    expect(await disableRes.json()).toEqual({
      enabled: false,
      token: null,
      url: null,
      createdAt: null,
    });

    const afterDisableRes = await worker.fetch(
      new Request(`https://slides.example.com/api/share/${rotated.token}`),
      env,
      dummyCtx,
    );
    expect(afterDisableRes.status).toBe(404);
  });

  it('revokes share links automatically when a slide is deleted', async () => {
    const env = makeEnv();
    const ownerEmail = 'owner@example.com';

    await saveSlide(env, makeDeck('deck-del', ownerEmail), ownerEmail);
    const ownerAuth = await createDirectMcpToken(env, ownerEmail);

    const enableRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-del/share', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    const { token } = (await enableRes.json()) as { token: string };

    await deleteSlide(env, 'deck-del');

    const afterDeleteRes = await worker.fetch(
      new Request(`https://slides.example.com/api/share/${token}`),
      env,
      dummyCtx,
    );
    expect(afterDeleteRes.status).toBe(404);
  });
});
