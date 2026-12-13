import { describe, expect, it } from 'vitest';
import { eventsForChanges } from './changes.ts';
import { type FileChange, SqlFileStore } from './files.ts';
import { memoryDb } from './test-utils.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('SqlFileStore', () => {
  it('stores large files in chunks and lists by prefix', () => {
    const changes: FileChange[] = [];
    const files = new SqlFileStore(memoryDb(), (c) => changes.push(...c));
    const big = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i % 251);
    files.put('slides/a/assets/video.bin', big, 'test');
    files.put('slides/a/index.tsx', bytes('export default [];'), 'test');
    files.put('slides/b/index.tsx', bytes('x'), 'test');
    expect(Buffer.from(files.get('slides/a/assets/video.bin') ?? []).equals(big)).toBe(true);
    expect(files.list('slides/a/').map((f) => f.path)).toEqual([
      'slides/a/assets/video.bin',
      'slides/a/index.tsx',
    ]);
    expect(files.info('slides/b/index.tsx')?.size).toBe(1);
    files.put('slides/b/index.tsx', bytes('y'), 'test');
    files.delete(['slides/b/index.tsx'], 'test');
    expect(changes.map((c) => `${c.kind} ${c.path}`)).toEqual([
      'create slides/a/assets/video.bin',
      'create slides/a/index.tsx',
      'create slides/b/index.tsx',
      'update slides/b/index.tsx',
      'delete slides/b/index.tsx',
    ]);
  });

  it('refuses files over 25 MB', () => {
    const files = new SqlFileStore(memoryDb());
    expect(() =>
      files.put('assets/huge.bin', new Uint8Array(25 * 1024 * 1024 + 1), 'test'),
    ).toThrow(/larger than 25 MB/);
    expect(files.isEmpty()).toBe(true);
  });

  it('keeps earlier versions of source files', () => {
    const files = new SqlFileStore(memoryDb());
    files.put('slides/a/index.tsx', bytes('one'), 'alice');
    files.put('slides/a/index.tsx', bytes('two'), 'mcp:Claude');
    files.put('slides/a/index.tsx', bytes('two'), 'mcp:Claude');
    files.put('slides/a/assets/logo.png', bytes('png'), 'alice');
    const history = files.revisions('slides/a/index.tsx');
    expect(history.map((r) => [r.actor, r.size])).toEqual([
      ['mcp:Claude', 3],
      ['alice', null],
    ]);
    expect(new TextDecoder().decode(files.revision(history[0].id)?.data ?? undefined)).toBe('one');
    expect(files.revisions('slides/a/assets/logo.png')).toEqual([]);
  });

  it('maps the absolute paths core uses onto project paths', async () => {
    const files = new SqlFileStore(memoryDb());
    const view = files.view('test');
    await view.put('/project/slides/a/index.tsx', bytes('x'));
    expect(files.getText('slides/a/index.tsx')).toBe('x');
    expect((await view.list('/project/slides/')).map((e) => e.key)).toEqual([
      '/project/slides/a/index.tsx',
    ]);
    expect(await view.get('/etc/passwd')).toBeNull();
    await expect(view.put('/elsewhere/file', bytes('x'))).rejects.toMatchObject({ code: 'EACCES' });
  });
});

describe('eventsForChanges', () => {
  it('turns file changes into the events open editors listen for', () => {
    expect(
      eventsForChanges([
        { path: 'slides/a/index.tsx', kind: 'update' },
        { path: 'slides/a/components/card.tsx', kind: 'create' },
        { path: 'slides/a/assets/logo.png', kind: 'create' },
        { path: 'assets/font.woff2', kind: 'update' },
        { path: 'slides/.folders.json', kind: 'update' },
      ]),
    ).toEqual([
      { event: 'open-slide:slide-changed', data: { slideIds: ['a'] } },
      { event: 'open-slide:assets-changed', data: { slideId: 'a' } },
      { event: 'open-slide:assets-changed', data: { slideId: '@global' } },
      { event: 'open-slide:files-changed' },
    ]);
  });

  it('reloads the deck list when a deck appears or a theme changes', () => {
    expect(eventsForChanges([{ path: 'slides/new/index.tsx', kind: 'create' }])).toEqual([
      { event: 'open-slide:slides-changed' },
    ]);
    expect(eventsForChanges([{ path: 'themes/ink.md', kind: 'update' }])).toEqual([
      { event: 'open-slide:slides-changed' },
    ]);
  });
});
