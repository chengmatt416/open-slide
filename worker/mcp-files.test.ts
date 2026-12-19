import { describe, expect, it } from 'vitest';
import { createDirectMcpToken } from './auth.js';
import { listDeckFiles, readDeckFile, replaceInText, writeDeckFiles } from './deck-files.js';
import worker from './index.js';
import type { Env, SlideDeck } from './types.js';

const env: Env = {};
const origin = 'https://slides.example.org';

async function token(user: string) {
  return (await createDirectMcpToken(env, `${user}@example.org`)).token;
}

async function call(user: string, path: string, body: object) {
  return worker.fetch(
    new Request(origin + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token(user)}` },
      body: JSON.stringify(body),
    }),
    env,
    {} as ExecutionContext,
  );
}

async function tool(name: string, args: object, user = 'editor') {
  const res = await call(user, '/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const body = (await res.json()) as {
    result: { isError?: boolean; content: { type: string; text?: string; data?: string }[] };
  };
  return { ...body.result, text: body.result.content.find((c) => c.type === 'text')?.text ?? '' };
}

const source = `import {Badge} from './helper';
const First=()=> <div><h1>Before</h1><Badge/></div>;
const Last=()=> <div>Last</div>;
export default [First,Last];`;
const helper = 'export const Badge=()=> <span>Beta</span>;';

async function importDeck(id: string) {
  const res = await call('editor', '/api/slides/import', {
    id,
    pageCount: 2,
    bundle: { entry: './index.tsx', modules: { './index.tsx': 'x', './helper.tsx': 'x' } },
    rawFiles: { 'index.tsx': source, 'helper.tsx': helper },
  });
  expect(res.status).toBe(200);
}

describe('MCP source tools', () => {
  it('lists, reads, edits, greps and undoes like a code editor', async () => {
    const id = 'agent-files';
    await importDeck(id);

    const list = await tool('list_slide_files', { id });
    expect(list.text).toContain('index.tsx\t4 lines');
    expect(list.text).toContain('helper.tsx\t1 lines');

    const read = await tool('read_slide_file', { id, path: 'index.tsx', offset: 2, limit: 1 });
    expect(read.text).toBe(
      '2\tconst First=()=> <div><h1>Before</h1><Badge/></div>;\n\n[showing lines 2-2 of 4; pass offset 3 to continue]',
    );

    const edit = await tool('edit_slide_file', {
      id,
      path: 'index.tsx',
      old_string: '<h1>Before</h1>',
      new_string: '<h1>After</h1>',
    });
    expect(edit.isError).toBeUndefined();
    expect(edit.text).toContain('2\tconst First=()=> <div><h1>After</h1><Badge/></div>;');

    const broken = await tool('edit_slide_file', {
      id,
      path: 'index.tsx',
      old_string: '<h1>After</h1>',
      new_string: '<h1>After</h2>',
    });
    expect(broken.isError).toBe(true);
    expect(broken.text).toMatch(/Syntax error in index.tsx, nothing was saved: .*\(2:/);

    const ambiguous = await tool('edit_slide_file', {
      id,
      path: 'index.tsx',
      old_string: '<div>',
      new_string: '<section>',
    });
    expect(ambiguous.text).toContain('occurs 2 times');

    const grep = await tool('grep_slide_files', { id, pattern: 'after|beta', ignore_case: true });
    expect(grep.text).toBe(
      'index.tsx:2: const First=()=> <div><h1>After</h1><Badge/></div>;\nhelper.tsx:1: export const Badge=()=> <span>Beta</span>;',
    );

    const created = await tool('write_slide_file', {
      id,
      path: 'parts/chip.tsx',
      content: 'export const Chip=()=> <b>New</b>;',
    });
    expect(created.text).toContain('Created parts/chip.tsx');
    expect((await tool('list_slide_files', { id })).text).toContain('parts/chip.tsx');

    expect((await tool('undo_slide_edit', { id })).text).toContain('parts/chip.tsx');
    const undone = await tool('undo_slide_edit', { id });
    expect(undone.text).toContain('<h1>Before</h1>');
    expect((await tool('read_slide_file', { id, path: 'index.tsx' })).text).toContain(
      '<h1>Before</h1>',
    );
    expect((await tool('undo_slide_edit', { id })).text).toContain('Nothing to undo');

    expect((await tool('read_slide_file', { id, path: 'index.tsx' }, 'visitor')).isError).toBe(
      true,
    );
  });

  it('keeps the page count in step when the entry changes the page list', async () => {
    const id = 'agent-pages';
    await importDeck(id);
    await tool('edit_slide_file', {
      id,
      path: 'index.tsx',
      old_string: 'export default [First,Last];',
      new_string: 'export default [First,Last,Last];',
    });
    const res = await call('editor', '/mcp', {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_presentation', arguments: { id } },
    });
    const deck = JSON.parse(((await res.json()) as any).result.content[0].text);
    expect(deck.pageCount).toBe(3);
  });

  it('renders a frame through Browser Run and maps elements back to source lines', async () => {
    const id = 'agent-preview';
    await importDeck(id);
    expect((await tool('preview_slide', { id, page: 1 })).text).toContain('Browser Run');

    let sent = '';
    env.BROWSER = {
      async script(code) {
        sent = code;
        return Response.json({
          success: true,
          result: {
            shot: 'AAAA',
            logs: ['error: boom'],
            probe: {
              state: 'ready',
              total: 2,
              elements: [
                { loc: '2:25', tag: 'h1', text: 'Before', x: 0, y: 0, w: 2000, h: 90, font: 14, off: '80px past right' },
                { loc: '2:25', tag: 'p', text: 'Long', x: 10, y: 100, w: 200, h: 40, clipped: [0, 30] },
              ],
            },
          },
        });
      },
    };
    try {
      const shot = await tool('preview_slide', { id, page: 1 });
      expect(shot.content[0]).toEqual({ type: 'image', data: 'AAAA', mimeType: 'image/jpeg' });
      expect(shot.text).toContain('Page 1 of 2 · rendered');
      expect(shot.text).toContain('off canvas: <h1> "Before" at index.tsx:2:25 sits 80px past right');
      expect(shot.text).toContain('clipped: <p> "Long" at index.tsx:2:25 hides 0px across, 30px down');
      expect(shot.text).toContain('small text');
      expect(shot.text).toContain('- error: boom');
      expect(sent).toContain(`${origin}/s/${id}/preview?p=1`);
      expect(sent).toContain('os_session');
    } finally {
      delete env.BROWSER;
    }
  });
});

describe('template deck files', () => {
  const deck = (): SlideDeck => ({
    id: 'generic',
    meta: { id: 'generic', title: 'Generic', createdAt: '' },
    design: { palette: { bg: '#000', text: '#fff', accent: '#f00' } },
    pages: [
      { layout: 'cover', title: 'Hello', notes: 'say hi' },
      { layout: 'custom-jsx', jsx: '<div>\n  Hi\n</div>' },
    ],
  });

  it('splits pages into json, jsx and css files and writes them back without losing notes', () => {
    const d = deck();
    expect(listDeckFiles(d).map((f) => f.path)).toEqual([
      'design.json',
      'pages/01.json',
      'pages/02.json',
      'pages/02.jsx',
    ]);
    const json = readDeckFile(d, 'pages/01.json');
    expect(json).not.toContain('notes');
    writeDeckFiles(d, {
      'pages/01.json': replaceInText(json, [{ old_string: '"Hello"', new_string: '"Hi there"' }], 'p'),
      'pages/02.jsx': '<div>Bye</div>',
      'pages/01.css': '.title { color: red }',
    });
    expect(d.pages[0]).toMatchObject({ title: 'Hi there', notes: 'say hi', customCss: '.title { color: red }' });
    expect(d.pages[1].jsx).toBe('<div>Bye</div>');
    expect(() => writeDeckFiles(d, { 'pages/01.json': '{ nope' })).toThrow('not valid JSON');
    expect(() => writeDeckFiles(d, { 'pages/09.json': '{}' })).toThrow('Cannot write');
  });
});
