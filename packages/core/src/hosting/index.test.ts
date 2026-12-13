import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createHostedApi, memoryFileStore, storeFs } from './index.ts';

const DECK = `import type { Page } from '@open-slide/core';

const One: Page = () => (
  <div style={{ padding: 120 }}>
    <h1>Hosted deck</h1>
  </div>
);

export const notes = ['First note'];

export default [One] satisfies Page[];
`;

async function setup() {
  const store = memoryFileStore();
  const fs = storeFs(store);
  await fs.writeFile('/project/slides/intro/index.tsx', DECK, 'utf8');
  const events: unknown[] = [];
  const api = createHostedApi({
    root: '/project',
    fs,
    events: {
      send: (event, data) => events.push([event, data]),
      reload: () => events.push('reload'),
      slidesChanged: () => events.push('slides-changed'),
    },
  });
  const call = async (method: string, path: string, body?: unknown, raw?: BodyInit) => {
    const res = await api(
      new Request(`https://deck.example${path}`, {
        method,
        headers: raw ? {} : { 'content-type': 'application/json', origin: 'https://deck.example' },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      }),
    );
    return res;
  };
  const json = async (method: string, path: string, body?: unknown) => {
    const res = await call(method, path, body);
    if (!res) throw new Error(`unhandled ${method} ${path}`);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { fs, events, call, json, api };
}

describe('createHostedApi', () => {
  it('passes requests it does not serve', async () => {
    const { call } = await setup();
    expect(await call('GET', '/index.html')).toBeNull();
    expect(await call('GET', '/__editor')).toBeNull();
  });

  it('creates, renames, duplicates and deletes decks', async () => {
    const { fs, json, events } = await setup();
    const created = await json('POST', '/__slides');
    expect(created).toEqual({ status: 200, body: { ok: true, slideId: 'untitled' } });
    expect(events).toContain('slides-changed');
    expect(await fs.readFile('/project/slides/untitled/index.tsx', 'utf8')).toContain('Untitled');

    expect((await json('PATCH', '/__slides/untitled', { name: 'Roadmap' })).status).toBe(200);
    expect(await fs.readFile('/project/slides/untitled/index.tsx', 'utf8')).toContain('Roadmap');
    expect(events).toContain('reload');

    const copy = await json('POST', '/__slides/intro/duplicate', {});
    expect(copy.body.slideId).toBe('intro-copy');
    expect(await fs.readdir('/project/slides')).toEqual(['intro', 'intro-copy', 'untitled']);

    expect((await json('DELETE', '/__slides/intro-copy')).status).toBe(200);
    expect(await fs.readdir('/project/slides')).toEqual(['.folders.json', 'intro', 'untitled']);
  });

  it('edits notes, comments and folders in the project files', async () => {
    const { fs, json } = await setup();
    const layout = await json('GET', '/__notes?slideId=intro');
    expect(layout.status).toBe(200);
    expect(
      (await json('PUT', '/__notes', { slideId: 'intro', index: 0, text: 'Hosted note' })).status,
    ).toBe(200);
    expect(await fs.readFile('/project/slides/intro/index.tsx', 'utf8')).toContain('Hosted note');

    const comment = await json('POST', '/__comments/add', {
      slideId: 'intro',
      line: 5,
      text: 'Bigger',
    });
    expect(comment.status).toBe(200);
    const listed = await json('GET', '/__comments?slideId=intro');
    expect(JSON.stringify(listed.body)).toContain('Bigger');

    const folder = await json('POST', '/__folders', {
      name: 'Talks',
      icon: { type: 'emoji', value: '🎤' },
    });
    expect(folder.status).toBe(200);
    const folderId = folder.body.id as string;
    expect((await json('PUT', '/__folders/assign', { slideId: 'intro', folderId })).status).toBe(
      200,
    );
    expect(JSON.parse(await fs.readFile('/project/slides/.folders.json', 'utf8'))).toMatchObject({
      assignments: { intro: folderId },
    });
  });

  it('imports a zipped deck into its own folder', async () => {
    const { fs, events, api } = await setup();
    const archive = zipSync({
      'Team update/index.tsx': strToU8(DECK),
      'Team update/assets/logo.svg': strToU8('<svg/>'),
    });
    const res = await api(
      new Request('https://deck.example/__import?name=Team%20update.zip', {
        method: 'POST',
        headers: { 'content-type': 'application/zip', origin: 'https://deck.example' },
        body: archive,
      }),
    );
    expect(await res?.json()).toEqual({ ok: true, slideId: 'team-update' });
    expect(await fs.readFile('/project/slides/team-update/assets/logo.svg', 'utf8')).toBe('<svg/>');
    expect(events).toContain('slides-changed');
  });

  it("saves a deck's speakers next to it", async () => {
    const { fs, json } = await setup();
    expect((await json('GET', '/__speakers?slideId=intro')).body).toEqual({
      speakers: [],
      pages: {},
    });
    const saved = await json('PUT', '/__speakers', {
      slideId: 'intro',
      speakers: [{ id: 'a', name: 'Ada' }],
      pages: { a: [0] },
    });
    expect(saved.status).toBe(200);
    expect(JSON.parse(await fs.readFile('/project/slides/intro/speakers.json', 'utf8'))).toEqual(
      saved.body,
    );
    expect((await json('GET', '/__speakers?slideId=missing')).status).toBe(404);
  });

  it('uploads, lists and serves assets', async () => {
    const { call, json } = await setup();
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const uploaded = await call('POST', '/__assets/intro/logo.png', undefined, png);
    expect(uploaded?.status).toBe(200);
    const listed = await json('GET', '/__assets/intro');
    expect(JSON.stringify(listed.body)).toContain('logo.png');
    const served = await call('GET', '/__assets/intro/logo.png');
    expect(served?.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await (served as Response).arrayBuffer())).toEqual(png);
  });
});
