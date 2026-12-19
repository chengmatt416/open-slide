import { describe, expect, it } from 'vitest';
import { createDirectMcpToken } from './auth.js';
import worker from './index.js';
import { defaultDesign } from './storage.js';
import type { Env, SlideDeck } from './types.js';

function createMockKv(): KVNamespace {
  const store = new Map<string, string | ArrayBuffer>();
  return {
    get: async (key: string, type?: string) => {
      const val = store.get(key);
      if (val === undefined) return null;
      if (type === 'arrayBuffer') {
        if (val instanceof ArrayBuffer) return val;
        return new TextEncoder().encode(val).buffer;
      }
      return typeof val === 'string' ? val : new TextDecoder().decode(val);
    },
    put: async (key: string, value: string | ArrayBuffer) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

const dummyCtx = {} as ExecutionContext;

function makeImportBody(id: string, title = 'Imported Talk') {
  return {
    id,
    meta: { id, title, createdAt: '2026-12-07T12:00:00.000Z' },
    design: defaultDesign,
    notes: ['Secret speaker note'],
    pageCount: 3,
    bundle: {
      entry: './index.tsx',
      modules: {
        './index.tsx': 'exports.default = [function P() { return null; }];',
      },
      assets: {
        '@assets/figma/ipad-home.png': 'figma/ipad-home.png',
      },
    },
  };
}

describe('worker ZIP slide import and nested assets', () => {
  it('imports compiled decks, isolates users on ID collisions, serves nested assets, and supports public sharing', async () => {
    const env: Env = { OPENSLIDE_KV: createMockKv() };
    const alice = await createDirectMcpToken(env, 'alice@example.com');
    const bob = await createDirectMcpToken(env, 'bob@example.com');

    const unauthRes = await worker.fetch(
      new Request('https://slides.example.com/api/slides/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeImportBody('launch-deck')),
      }),
      env,
      dummyCtx,
    );
    expect(unauthRes.status).toBe(401);

    const aliceImportRes = await worker.fetch(
      new Request('https://slides.example.com/api/slides/import', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${alice.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(makeImportBody('launch-deck', 'Alice Launch')),
      }),
      env,
      dummyCtx,
    );
    expect(aliceImportRes.status).toBe(200);
    expect(await aliceImportRes.json()).toEqual({
      ok: true,
      slideId: 'launch-deck',
      replaced: false,
    });

    // Upload a nested PNG asset under Alice's deck scope
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const assetUploadRes = await worker.fetch(
      new Request(
        'https://slides.example.com/__assets/launch-deck/figma/ipad-home.png?overwrite=1',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${alice.token}`,
            'Content-Type': 'image/png',
          },
          body: pngBytes,
        },
      ),
      env,
      dummyCtx,
    );
    expect(assetUploadRes.status).toBe(200);
    const assetEntry = (await assetUploadRes.json()) as { url: string; name: string };
    expect(assetEntry.name).toBe('figma/ipad-home.png');
    expect(assetEntry.url).toBe('/__assets/launch-deck/figma/ipad-home.png');

    // Public visitor can fetch the nested asset
    const assetGetRes = await worker.fetch(
      new Request('https://slides.example.com/__assets/launch-deck/figma/ipad-home.png'),
      env,
      dummyCtx,
    );
    expect(assetGetRes.status).toBe(200);
    expect(assetGetRes.headers.get('Content-Type')).toBe('image/png');

    // Path traversal is rejected
    const traversalRes = await worker.fetch(
      new Request('https://slides.example.com/__assets/launch-deck/..%2Fsecret.png'),
      env,
      dummyCtx,
    );
    expect(traversalRes.status).toBe(400);

    // Bob importing the same slug does NOT overwrite Alice's deck
    const bobImportRes = await worker.fetch(
      new Request('https://slides.example.com/api/slides/import', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bob.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(makeImportBody('launch-deck', 'Bob Launch')),
      }),
      env,
      dummyCtx,
    );
    expect(bobImportRes.status).toBe(200);
    const bobImport = (await bobImportRes.json()) as { slideId: string; replaced: boolean };
    expect(bobImport.replaced).toBe(false);
    expect(bobImport.slideId).not.toBe('launch-deck');
    expect(bobImport.slideId.startsWith('launch-deck-')).toBe(true);

    // Alice re-importing her own slug updates it in place
    const aliceReimportRes = await worker.fetch(
      new Request('https://slides.example.com/api/slides/import', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${alice.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(makeImportBody('launch-deck', 'Alice Launch v2')),
      }),
      env,
      dummyCtx,
    );
    expect(await aliceReimportRes.json()).toEqual({
      ok: true,
      slideId: 'launch-deck',
      replaced: true,
    });

    // Alice shares her compiled deck; anonymous visitor receives sanitized compiled bundle
    const shareRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/launch-deck/share', {
        method: 'POST',
        headers: { Authorization: `Bearer ${alice.token}` },
      }),
      env,
      dummyCtx,
    );
    const { token } = (await shareRes.json()) as { token: string };

    const visitorRes = await worker.fetch(
      new Request(`https://slides.example.com/api/share/${token}`),
      env,
      dummyCtx,
    );
    expect(visitorRes.status).toBe(200);
    const visitorPayload = (await visitorRes.json()) as {
      slideId: string;
      bundled: boolean;
      slide: SlideDeck;
    };
    expect(visitorPayload.bundled).toBe(false);
    expect(visitorPayload.slide.renderMode).toBe('compiled');
    expect(visitorPayload.slide.meta.title).toBe('Alice Launch v2');
    expect(visitorPayload.slide.meta.ownerEmail).toBeUndefined();
    expect(visitorPayload.slide.notes).toBeUndefined();
    expect(visitorPayload.slide.bundle?.entry).toBe('./index.tsx');

    // Deleting Alice's deck cleans up its assets and share token
    const deleteRes = await worker.fetch(
      new Request('https://slides.example.com/__slides/launch-deck', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${alice.token}` },
      }),
      env,
      dummyCtx,
    );
    expect(deleteRes.status).toBe(200);

    const assetAfterDelete = await worker.fetch(
      new Request('https://slides.example.com/__assets/launch-deck/figma/ipad-home.png'),
      env,
      dummyCtx,
    );
    expect(assetAfterDelete.status).toBe(404);
  });
});
