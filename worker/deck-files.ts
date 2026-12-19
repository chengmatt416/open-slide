import { syntaxErrorOf } from '../packages/core/src/editing/babel-walk';
import { pageCountOfSource } from '../packages/core/src/editing/slide-ops';
import { updateSources } from './compiled.js';
import type { SlideDeck, SlidePage } from './types.js';

export type DeckFile = { path: string; lines: number; bytes: number; role: string };

const PAGE_FILE = /^pages\/(\d+)\.(json|jsx|css)$/;
const OWNED_ELSEWHERE = ['jsx', 'customCss', 'notes'] as const;

function pageName(index: number, total: number) {
  return String(index + 1).padStart(Math.max(2, String(total).length), '0');
}

function lineCount(text: string) {
  return text === '' ? 0 : text.split('\n').length;
}

function pageJson(page: SlidePage) {
  const rest: Record<string, unknown> = { ...page };
  for (const key of OWNED_ELSEWHERE) delete rest[key];
  return `${JSON.stringify(rest, null, 2)}\n`;
}

function parsePagePath(deck: SlideDeck, path: string) {
  const match = PAGE_FILE.exec(path);
  if (!match) return null;
  const index = Number(match[1]) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= deck.pages.length) return null;
  return { index, ext: match[2] as 'json' | 'jsx' | 'css' };
}

function genericFiles(deck: SlideDeck): Record<string, { text: string; role: string }> {
  const files: Record<string, { text: string; role: string }> = {
    'design.json': {
      text: `${JSON.stringify(deck.design ?? {}, null, 2)}\n`,
      role: 'Design tokens: palette, fonts, type scale, radius',
    },
  };
  if (deck.customCss) files['deck.css'] = { text: deck.customCss, role: 'Deck-wide custom CSS' };
  deck.pages.forEach((page, i) => {
    const name = pageName(i, deck.pages.length);
    files[`pages/${name}.json`] = {
      text: pageJson(page),
      role: `Page ${i + 1} content${page.layout ? ` (${page.layout})` : ''}`,
    };
    if (typeof page.jsx === 'string')
      files[`pages/${name}.jsx`] = { text: page.jsx, role: `Page ${i + 1} JSX` };
    if (typeof page.customCss === 'string')
      files[`pages/${name}.css`] = { text: page.customCss, role: `Page ${i + 1} CSS` };
  });
  return files;
}

function compiledFiles(deck: SlideDeck): Record<string, { text: string; role: string }> {
  const entry = deck.bundle?.entry.replace(/^\.\//, '') ?? '';
  const sources = deck.sources ?? {};
  if (!Object.hasOwn(sources, entry))
    throw new Error(
      'This presentation was imported without source files. Import the original ZIP again to edit it.',
    );
  return Object.fromEntries(
    Object.entries(sources).map(([path, text]) => [
      path,
      { text, role: path === entry ? 'Entry: pages, design, transition' : 'Module' },
    ]),
  );
}

function filesOf(deck: SlideDeck) {
  return deck.renderMode === 'compiled' ? compiledFiles(deck) : genericFiles(deck);
}

export function listDeckFiles(deck: SlideDeck): DeckFile[] {
  return Object.entries(filesOf(deck)).map(([path, { text, role }]) => ({
    path,
    lines: lineCount(text),
    bytes: new TextEncoder().encode(text).length,
    role,
  }));
}

export function readDeckFile(deck: SlideDeck, path: string): string {
  const file = filesOf(deck)[normalizePath(path)];
  if (!file) throw new Error(`No file "${path}". Call list_slide_files to see the deck's files.`);
  return file.text;
}

export function normalizePath(path: string) {
  return String(path ?? '')
    .trim()
    .replace(/^\.?\//, '');
}

function parseJsonObject(path: string, text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new Error(`${path} is not valid JSON: ${(err as Error).message}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${path} must hold a JSON object.`);
  return value as Record<string, unknown>;
}

/** Applies whole-file contents to the deck, validating each before anything is kept. */
export function writeDeckFiles(deck: SlideDeck, changes: Record<string, string>) {
  if (deck.renderMode === 'compiled') return writeCompiled(deck, changes);
  const pages = deck.pages.map((page) => ({ ...page }));
  let design = deck.design;
  let customCss = deck.customCss;
  for (const [raw, text] of Object.entries(changes)) {
    const path = normalizePath(raw);
    if (path === 'design.json') {
      design = parseJsonObject(path, text) as unknown as SlideDeck['design'];
      continue;
    }
    if (path === 'deck.css') {
      customCss = text || undefined;
      continue;
    }
    const target = parsePagePath(deck, path);
    if (!target)
      throw new Error(
        `Cannot write "${path}". Editable files are design.json, deck.css and pages/NN.json|jsx|css for existing pages.`,
      );
    const page = pages[target.index];
    if (target.ext === 'json') {
      const next = parseJsonObject(path, text) as SlidePage;
      for (const key of OWNED_ELSEWHERE) {
        if (key in next && key !== 'notes')
          throw new Error(`Edit ${key} in pages/${pageName(target.index, pages.length)}.${key === 'jsx' ? 'jsx' : 'css'}.`);
        delete (next as Record<string, unknown>)[key];
      }
      pages[target.index] = {
        ...next,
        ...(page.jsx !== undefined && { jsx: page.jsx }),
        ...(page.customCss !== undefined && { customCss: page.customCss }),
        ...(page.notes !== undefined && { notes: page.notes }),
      };
    } else if (target.ext === 'jsx') {
      page.jsx = text;
    } else {
      page.customCss = text || undefined;
    }
  }
  deck.pages = pages;
  deck.design = design;
  deck.customCss = customCss;
}

function writeCompiled(deck: SlideDeck, changes: Record<string, string>) {
  const bundle = deck.bundle;
  if (!bundle) throw new Error('Missing presentation bundle');
  const entry = bundle.entry.replace(/^\.\//, '');
  const normalized = Object.fromEntries(
    Object.entries(changes).map(([path, text]) => [normalizePath(path), text]),
  );
  const modules = { ...bundle.modules };
  for (const path of Object.keys(normalized)) {
    if (!/^[\w./-]+\.[jt]sx?$/i.test(path) || path.includes('..'))
      throw new Error(`Cannot write "${path}": only .ts, .tsx, .js and .jsx modules are editable.`);
    if (!Object.hasOwn(modules, `./${path}`)) modules[`./${path}`] = '';
  }
  for (const [path, text] of Object.entries(normalized)) {
    const error = syntaxErrorOf(path, text);
    if (error) throw new Error(`Syntax error in ${path}, nothing was saved: ${error}`);
  }
  const draft: SlideDeck = {
    ...deck,
    bundle: { ...bundle, modules },
    sources: { ...deck.sources },
  };
  try {
    updateSources(draft, normalized);
  } catch (err) {
    throw new Error(`Compile failed, nothing was saved: ${(err as Error).message}`);
  }
  deck.bundle = draft.bundle;
  deck.sources = draft.sources;
  const source = normalized[entry];
  if (source === undefined) return;
  const count = pageCountOfSource(source);
  if (count === null)
    throw new Error(`${entry} must keep \`export default [...]\` as an array of page components.`);
  if (count !== deck.pageCount) {
    deck.pageCount = count;
    deck.notes = Array.from({ length: count }, (_, i) => deck.notes?.[i]);
  }
}

export type Replacement = { old_string: string; new_string: string; replace_all?: boolean };

export function replaceInText(text: string, edits: Replacement[], path: string) {
  let next = text;
  edits.forEach((edit, i) => {
    const label = edits.length > 1 ? `Edit ${i + 1}` : 'The edit';
    if (typeof edit?.old_string !== 'string' || typeof edit?.new_string !== 'string')
      throw new Error(`${label} needs old_string and new_string.`);
    if (edit.old_string === '') throw new Error(`${label} has an empty old_string.`);
    if (edit.old_string === edit.new_string)
      throw new Error(`${label} would not change anything.`);
    const count = next.split(edit.old_string).length - 1;
    if (count === 0)
      throw new Error(
        `${label}: old_string was not found in ${path}. Read the file again; whitespace and indentation must match exactly.`,
      );
    if (count > 1 && !edit.replace_all)
      throw new Error(
        `${label}: old_string occurs ${count} times in ${path}. Add surrounding lines to make it unique, or pass replace_all.`,
      );
    next = edit.replace_all
      ? next.split(edit.old_string).join(edit.new_string)
      : next.replace(edit.old_string, () => edit.new_string);
  });
  return next;
}

export function numbered(text: string, offset = 1, limit = 2000) {
  const lines = text.split('\n');
  const start = Math.max(1, Math.floor(offset));
  const slice = lines.slice(start - 1, start - 1 + Math.max(1, Math.floor(limit)));
  const width = String(start + slice.length - 1).length;
  const body = slice
    .map((line, i) => {
      const clipped = line.length > 2000 ? `${line.slice(0, 2000)}… [line truncated]` : line;
      return `${String(start + i).padStart(width, ' ')}\t${clipped}`;
    })
    .join('\n');
  return { body, start, end: start + slice.length - 1, total: lines.length };
}

/** A few numbered lines around the first place `before` and `after` differ, to confirm an edit. */
export function changeSnippet(before: string, after: string, context = 4) {
  const a = before.split('\n');
  const b = after.split('\n');
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let tailA = a.length - 1;
  let tailB = b.length - 1;
  while (tailA >= top && tailB >= top && a[tailA] === b[tailB]) {
    tailA--;
    tailB--;
  }
  const from = Math.max(0, top - context);
  const to = Math.min(b.length - 1, Math.max(tailB, top) + context);
  return numbered(after, from + 1, to - from + 1).body;
}

export function grepDeck(
  deck: SlideDeck,
  pattern: string,
  options: { path?: string; ignoreCase?: boolean; context?: number; limit?: number } = {},
) {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, options.ignoreCase ? 'i' : '');
  } catch (err) {
    throw new Error(`Invalid pattern: ${(err as Error).message}`);
  }
  const only = options.path ? normalizePath(options.path) : null;
  const context = Math.min(10, Math.max(0, Math.floor(options.context ?? 0)));
  const limit = Math.min(500, Math.max(1, Math.floor(options.limit ?? 100)));
  const out: string[] = [];
  let matches = 0;
  for (const [path, { text }] of Object.entries(filesOf(deck))) {
    if (only && path !== only && !path.startsWith(only.endsWith('/') ? only : `${only}/`)) continue;
    const lines = text.split('\n');
    let printed = -1;
    for (let i = 0; i < lines.length && matches < limit; i++) {
      if (!regex.test(lines[i])) continue;
      matches++;
      const from = Math.max(printed + 1, i - context);
      if (context && out.length && from > printed + 1) out.push('--');
      for (let j = from; j <= Math.min(lines.length - 1, i + context); j++) {
        out.push(`${path}:${j + 1}${j === i ? ':' : '-'} ${lines[j]}`);
        printed = j;
      }
    }
  }
  return { matches, truncated: matches >= limit, text: out.join('\n') };
}
