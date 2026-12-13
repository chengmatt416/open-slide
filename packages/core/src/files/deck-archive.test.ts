import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DeckArchiveError, readDeckArchive } from './deck-archive.ts';

const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));

const names = (bytes: Uint8Array) => [...readDeckArchive(bytes).files.keys()].sort();

describe('readDeckArchive', () => {
  it('reads a zipped deck folder', () => {
    const archive = readDeckArchive(
      zip({ 'my-talk/index.tsx': 'x', 'my-talk/assets/logo.png': 'p', 'my-talk/notes.md': 'n' }),
    );
    expect(archive.name).toBe('my-talk');
    expect([...archive.files.keys()].sort()).toEqual(['assets/logo.png', 'index.tsx', 'notes.md']);
  });

  it('reads a deck whose files sit at the archive root', () => {
    const archive = readDeckArchive(zip({ 'index.tsx': 'x', 'assets/a.png': 'p' }));
    expect(archive.name).toBe('');
    expect([...archive.files.keys()].sort()).toEqual(['assets/a.png', 'index.tsx']);
  });

  it('finds the deck inside a project archive', () => {
    const bytes = zip({
      'project/package.json': '{}',
      'project/slides/intro/index.tsx': 'x',
      'project/slides/intro/parts/index.tsx': 'y',
    });
    expect(readDeckArchive(bytes).name).toBe('intro');
    expect(names(bytes)).toEqual(['index.tsx', 'parts/index.tsx']);
  });

  it('drops OS metadata and dependency folders', () => {
    const bytes = zip({
      'deck/index.tsx': 'x',
      'deck/.DS_Store': '',
      '__MACOSX/deck/._index.tsx': '',
      'deck/node_modules/react/index.js': '',
    });
    expect(names(bytes)).toEqual(['index.tsx']);
  });

  it('rejects archives without a deck or with several', () => {
    expect(() => readDeckArchive(zip({ 'readme.md': 'x' }))).toThrow(DeckArchiveError);
    expect(() => readDeckArchive(zip({ 'a/index.tsx': 'x', 'b/index.tsx': 'y' }))).toThrow(
      /more than one deck/,
    );
  });

  it('rejects files that are not ZIP archives', () => {
    expect(() => readDeckArchive(strToU8('hello'))).toThrow(/not a valid ZIP/);
  });

  it('never resolves entries outside the deck folder', () => {
    const bytes = zip({ 'deck/index.tsx': 'x', 'deck/../../evil.txt': 'e' });
    expect(names(bytes)).toEqual(['index.tsx']);
  });
});
