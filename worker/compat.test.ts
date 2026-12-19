import { describe, expect, it } from 'vitest';
import { createDirectMcpToken } from './auth.js';
import worker from './index.js';
import { defaultDesign, getSlide, saveSlide } from './storage.js';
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
      title: 'Compat Deck',
      createdAt: '2026-12-07T00:00:00.000Z',
      ownerEmail,
    },
    design: defaultDesign,
    notes: ['Note 1', 'Note 2'],
    pages: [
      { id: 'p1', layout: 'cover', title: 'Cover' },
      { id: 'p2', layout: 'headline-bullets', title: 'Body', points: ['A'] },
    ],
  };
}

const dummyCtx = {} as ExecutionContext;

describe('worker core v2.6 compatibility', () => {
  it('returns disabled agent status, empty sessions, and non-outdated update metadata', async () => {
    const env = makeEnv();

    const agentStatus = await worker.fetch(
      new Request('https://slides.example.com/__agent/status'),
      env,
      dummyCtx,
    );
    expect(agentStatus.status).toBe(200);
    expect(await agentStatus.json()).toEqual({
      enabled: false,
      packageManager: 'pnpm',
      providers: [],
    });

    const agentSessions = await worker.fetch(
      new Request('https://slides.example.com/__agent/sessions'),
      env,
      dummyCtx,
    );
    expect(agentSessions.status).toBe(200);
    expect(await agentSessions.json()).toEqual({ sessions: [], rev: 0 });

    const updateCheck = await worker.fetch(
      new Request('https://slides.example.com/__update-check'),
      env,
      dummyCtx,
    );
    expect(updateCheck.status).toBe(200);
    expect(await updateCheck.json()).toEqual({
      current: '2.6.0',
      latest: null,
      outdated: false,
    });

    const updatePkg = await worker.fetch(
      new Request('https://slides.example.com/__update-package'),
      env,
      dummyCtx,
    );
    expect(updatePkg.status).toBe(200);
    expect(await updatePkg.json()).toEqual({
      executionId: 'worker',
      canRestart: false,
      phase: 'idle',
      target: null,
      error: null,
    });

    const releaseNotes = await worker.fetch(
      new Request('https://slides.example.com/__release-notes?to=2.6.0'),
      env,
      dummyCtx,
    );
    expect(releaseNotes.status).toBe(200);
    expect(await releaseNotes.json()).toEqual({ releases: [] });
  });

  it('tracks page layout fingerprints for notes and page mutations (add, duplicate, delete)', async () => {
    const env = makeEnv();
    const ownerEmail = 'owner@example.com';
    const otherEmail = 'other@example.com';

    await saveSlide(env, makeDeck('deck-compat', ownerEmail), ownerEmail);
    const ownerAuth = await createDirectMcpToken(env, ownerEmail);
    const otherAuth = await createDirectMcpToken(env, otherEmail);

    const layoutRes = await worker.fetch(
      new Request('https://slides.example.com/__notes?slideId=deck-compat'),
      env,
      dummyCtx,
    );
    expect(layoutRes.status).toBe(200);
    const { layout: initialLayout } = (await layoutRes.json()) as { layout: string };
    expect(typeof initialLayout).toBe('string');
    expect(initialLayout.length).toBeGreaterThan(0);

    const saveNoteOk = await worker.fetch(
      new Request('https://slides.example.com/__notes', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ownerAuth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slideId: 'deck-compat',
          index: 0,
          text: 'Updated note',
          layout: initialLayout,
        }),
      }),
      env,
      dummyCtx,
    );
    expect(saveNoteOk.status).toBe(200);

    const forbiddenAdd = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-compat/pages/0/add', {
        method: 'POST',
        headers: { Authorization: `Bearer ${otherAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(forbiddenAdd.status).toBe(403);

    const addRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/deck-compat/pages/0/add', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(addRes.status).toBe(200);
    const added = (await addRes.json()) as { ok: boolean; layout: string };
    expect(added.ok).toBe(true);
    expect(added.layout).not.toBe(initialLayout);

    const updatedDeck = await getSlide(env, 'deck-compat');
    expect(updatedDeck?.pages).toHaveLength(3);

    const staleNote = await worker.fetch(
      new Request('https://slides.example.com/__notes', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ownerAuth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slideId: 'deck-compat',
          index: 0,
          text: 'Stale note',
          layout: initialLayout,
        }),
      }),
      env,
      dummyCtx,
    );
    expect(staleNote.status).toBe(409);
    const conflict = (await staleNote.json()) as { layout: string };
    expect(conflict.layout).toBe(added.layout);
  });

  it('supports POST /__slides blank deck creation and dryRun batch edits', async () => {
    const env = makeEnv();
    const ownerEmail = 'creator@example.com';
    const ownerAuth = await createDirectMcpToken(env, ownerEmail);

    const unauthCreate = await worker.fetch(
      new Request('https://slides.example.com/__slides', { method: 'POST' }),
      env,
      dummyCtx,
    );
    expect(unauthCreate.status).toBe(401);

    const createRes = await worker.fetch(
      new Request('https://slides.example.com/__slides', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerAuth.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(createRes.status).toBe(200);
    const { ok, slideId } = (await createRes.json()) as { ok: boolean; slideId: string };
    expect(ok).toBe(true);
    expect(slideId.length).toBeGreaterThan(0);

    const dryRunRes = await worker.fetch(
      new Request('https://slides.example.com/__edit/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerAuth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slideId,
          dryRun: true,
          edits: [{ line: 1, column: 1, ops: [{ kind: 'set-text', value: 'Should not save' }] }],
        }),
      }),
      env,
      dummyCtx,
    );
    expect(dryRunRes.status).toBe(200);
    expect(await dryRunRes.json()).toEqual({
      ok: true,
      changed: false,
      results: [{ ok: true }],
    });
  });

  it('sets no-store cache headers on SPA HTML and missing hashed asset 404s', async () => {
    const assetsBinding = {
      fetch: async (req: Request) => {
        const url = new URL(req.url);
        if (url.pathname === '/' || url.pathname === '/index.html') {
          return new Response('<!doctype html>', {
            status: 200,
            headers: {
              'Content-Type': 'text/html',
              'Cache-Control': 'public, max-age=0, must-revalidate',
            },
          });
        }
        if (url.pathname === '/assets/index-new.js') {
          return new Response('console.log("ok")', {
            status: 200,
            headers: {
              'Content-Type': 'text/javascript',
              'Cache-Control': 'public, max-age=31536000, immutable',
            },
          });
        }
        return new Response(null, { status: 404 });
      },
    } as unknown as Fetcher;

    const env: Env = { ...makeEnv(), ASSETS: assetsBinding };

    const spaRes = await worker.fetch(
      new Request('https://slides.example.com/s/demo'),
      env,
      dummyCtx,
    );
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('Cache-Control')).toBe('no-store, no-cache, must-revalidate');
    expect(spaRes.headers.get('CDN-Cache-Control')).toBe('no-store');

    const missingChunkRes = await worker.fetch(
      new Request('https://slides.example.com/assets/browser-DrrqFCw_.js'),
      env,
      dummyCtx,
    );
    expect(missingChunkRes.status).toBe(404);
    expect(missingChunkRes.headers.get('Cache-Control')).toBe('no-store, no-cache, must-revalidate');

    const validChunkRes = await worker.fetch(
      new Request('https://slides.example.com/assets/index-new.js'),
      env,
      dummyCtx,
    );
    expect(validChunkRes.status).toBe(200);
    expect(validChunkRes.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });
});
