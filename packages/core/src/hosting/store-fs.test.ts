import { describe, expect, it } from 'vitest';
import { memoryFileStore, storeFs } from './store-fs.ts';

const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: { code?: string }) => e.code,
  );

describe('storeFs', () => {
  it('reads and writes files with Node error codes', async () => {
    const fs = storeFs(memoryFileStore());
    await fs.writeFile('/p/slides/a/index.tsx', 'hello', 'utf8');
    expect(await fs.readFile('/p/slides/a/index.tsx', 'utf8')).toBe('hello');
    expect(await fs.readFile('/p/slides/a/index.tsx')).toEqual(new TextEncoder().encode('hello'));
    expect(await code(fs.readFile('/p/slides/b/index.tsx', 'utf8'))).toBe('ENOENT');
    expect(await code(fs.readFile('/p/slides/a', 'utf8'))).toBe('EISDIR');
    expect(await code(fs.access('/p/slides/a'))).toBe('ok');
    expect((await fs.stat('/p/slides/a/index.tsx')).size).toBe(5);
    expect((await fs.stat('/p/slides')).isDirectory()).toBe(true);
  });

  it('keeps empty directories and refuses to make one twice', async () => {
    const fs = storeFs(memoryFileStore());
    await fs.mkdir('/p/slides', { recursive: true });
    await fs.mkdir('/p/slides/untitled');
    expect(await code(fs.mkdir('/p/slides/untitled'))).toBe('EEXIST');
    expect(await code(fs.mkdir('/p/slides/untitled', { recursive: true }))).toBe('ok');
    expect(await fs.readdir('/p/slides')).toEqual(['untitled']);
    await fs.writeFile('/p/slides/untitled/index.tsx', 'x');
    await fs.writeFile('/p/slides/.folders.json', '{}');
    const entries = await fs.readdir('/p/slides', { withFileTypes: true });
    expect(entries.map((e) => [e.name, e.isDirectory()])).toEqual([
      ['.folders.json', false],
      ['untitled', true],
    ]);
    expect(await code(fs.readdir('/p/slides/untitled/index.tsx'))).toBe('ENOTDIR');
    expect(await code(fs.readdir('/p/nothing'))).toBe('ENOENT');
  });

  it('renames, copies and removes directories', async () => {
    const fs = storeFs(memoryFileStore());
    await fs.writeFile('/p/slides/a/index.tsx', 'a');
    await fs.writeFile('/p/slides/a/assets/logo.svg', '<svg/>');
    await fs.writeFile('/p/slides/b/index.tsx', 'b');

    expect(await code(fs.rename('/p/slides/a', '/p/slides/b'))).toBe('ENOTEMPTY');
    await fs.rename('/p/slides/a', '/p/slides/c');
    expect(await fs.readdir('/p/slides')).toEqual(['b', 'c']);
    expect(await fs.readFile('/p/slides/c/assets/logo.svg', 'utf8')).toBe('<svg/>');

    const keep = { recursive: true, errorOnExist: true, force: false };
    expect(await code(fs.cp('/p/slides/c', '/p/slides/b', keep))).toBe('EEXIST');
    expect(await fs.readFile('/p/slides/b/index.tsx', 'utf8')).toBe('b');
    await fs.cp('/p/slides/c', '/p/slides/b', { recursive: true });
    expect(await fs.readFile('/p/slides/b/index.tsx', 'utf8')).toBe('a');
    await fs.cp('/p/slides/c', '/p/slides/e', keep);
    expect(await fs.readFile('/p/slides/e/assets/logo.svg', 'utf8')).toBe('<svg/>');

    expect(await code(fs.rm('/p/slides/c'))).toBe('EISDIR');
    await fs.rm('/p/slides/c', { recursive: true, force: true });
    expect(await code(fs.access('/p/slides/c'))).toBe('ENOENT');
    expect(await code(fs.rm('/p/slides/c'))).toBe('ENOENT');
    expect(await code(fs.rm('/p/slides/c', { force: true }))).toBe('ok');
    expect(await code(fs.unlink('/p/slides/b'))).toBe('EISDIR');
  });
});
