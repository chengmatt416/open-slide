import {
  changeSnippet,
  grepDeck,
  listDeckFiles,
  normalizePath,
  numbered,
  type Replacement,
  readDeckFile,
  replaceInText,
  writeDeckFiles,
} from './deck-files.js';
import { previewSlide } from './mcp-preview.js';
import { canUserEditSlide, getSlide, kvGet, kvPut, saveSlide } from './storage.js';
import type { Env, SlideDeck } from './types.js';

type User = { email: string; role: 'admin' | 'user' } | null | undefined;

const ID = { type: 'string', description: 'Presentation ID' };
const PATH = {
  type: 'string',
  description: 'File path exactly as list_slide_files shows it, e.g. "index.tsx" or "pages/03.json"',
};

export const FILE_TOOLS = [
  {
    name: 'list_slide_files',
    description:
      'List the source files behind a presentation, with line counts. Start here to work on a deck the way a coding agent works on a repo: list → read_slide_file → edit_slide_file → preview_slide to look at the result → fix → undo_slide_edit if a change went wrong. Compiled (TSX) decks expose their real modules; template decks expose design.json, deck.css and one pages/NN.json per page (plus pages/NN.jsx and pages/NN.css where the page has them).',
    inputSchema: { type: 'object', properties: { id: ID }, required: ['id'] },
  },
  {
    name: 'read_slide_file',
    description:
      'Read a presentation source file with line numbers (cat -n format). Read a file before editing it. Long files can be read in parts with offset and limit.',
    inputSchema: {
      type: 'object',
      properties: {
        id: ID,
        path: PATH,
        offset: { type: 'number', description: '1-based line to start from (default 1)' },
        limit: { type: 'number', description: 'Maximum lines to return (default 2000)' },
      },
      required: ['id', 'path'],
    },
  },
  {
    name: 'edit_slide_file',
    description:
      'Replace exact text in a presentation source file, like a code editor. old_string must match the file exactly (indentation included; never include the line-number prefix from read_slide_file) and must be unique unless replace_all is true. Pass edits[] to apply several replacements atomically. The result is compiled and validated before it is saved; nothing is saved if any edit fails. Returns the changed lines and keeps an undo step. Speaker notes are not in the source: use update_speaker_notes. To add, remove or reorder pages prefer add_slide_page, delete_slide_page and reorder_slide_pages so notes stay aligned.',
    inputSchema: {
      type: 'object',
      properties: {
        id: ID,
        path: PATH,
        old_string: { type: 'string', description: 'Exact text to replace' },
        new_string: { type: 'string', description: 'Replacement text' },
        replace_all: { type: 'boolean', description: 'Replace every occurrence (default false)' },
        edits: {
          type: 'array',
          description: 'Several replacements applied in order, all or nothing',
          items: {
            type: 'object',
            properties: {
              old_string: { type: 'string' },
              new_string: { type: 'string' },
              replace_all: { type: 'boolean' },
            },
            required: ['old_string', 'new_string'],
          },
        },
      },
      required: ['id', 'path'],
    },
  },
  {
    name: 'write_slide_file',
    description:
      'Replace a presentation source file with new contents, or create a new .ts/.tsx module in a compiled deck. Prefer edit_slide_file for changes to an existing file. Compiled and validated before saving; keeps an undo step.',
    inputSchema: {
      type: 'object',
      properties: {
        id: ID,
        path: PATH,
        content: { type: 'string', description: 'The complete new file contents' },
      },
      required: ['id', 'path', 'content'],
    },
  },
  {
    name: 'grep_slide_files',
    description:
      'Search a presentation\'s source files with a regular expression. Returns "path:line: text" matches, with optional context lines.',
    inputSchema: {
      type: 'object',
      properties: {
        id: ID,
        pattern: { type: 'string', description: 'JavaScript regular expression' },
        path: { type: 'string', description: 'Limit the search to this file or folder' },
        ignore_case: { type: 'boolean' },
        context: { type: 'number', description: 'Lines of context around each match (0-10)' },
      },
      required: ['id', 'pattern'],
    },
  },
  {
    name: 'undo_slide_edit',
    description:
      'Undo the most recent edit_slide_file or write_slide_file change on a presentation. Refuses when the file has changed since (for example in the browser editor); read it again and edit instead.',
    inputSchema: { type: 'object', properties: { id: ID }, required: ['id'] },
  },
  {
    name: 'preview_slide',
    description:
      'Render one page of a presentation in a real browser and return a screenshot of the 1920×1080 frame, plus layout diagnostics: render errors, console errors, clipped text, elements off the canvas, broken images, text too small to read, and each visible element\'s box mapped to its source file:line. Call it after editing to check the result, the way a developer looks at the page. Pass region to zoom into part of the canvas at full resolution, and step to see a build step.',
    inputSchema: {
      type: 'object',
      properties: {
        id: ID,
        page: { type: 'number', description: '1-based page number (default 1)' },
        step: {
          type: 'number',
          description: 'Build step to show for pages that reveal content on click (0 = before any)',
        },
        region: {
          type: 'object',
          description: 'Canvas area to zoom into, in 1920×1080 canvas pixels',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
          },
          required: ['x', 'y', 'width', 'height'],
        },
      },
      required: ['id'],
    },
  },
];

const FILE_TOOL_NAMES = new Set(FILE_TOOLS.map((t) => t.name));

type HistoryEntry = { at: string; path: string; before: string; after: string };
const HISTORY_LIMIT = 15;
const historyKey = (id: string) => `mcp-history:${id}`;

async function loadHistory(env: Env, id: string): Promise<HistoryEntry[]> {
  try {
    const raw = await kvGet(env, historyKey(id));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function saveHistory(env: Env, id: string, list: HistoryEntry[]) {
  let kept = list.slice(-HISTORY_LIMIT);
  let value = JSON.stringify(kept);
  while (value.length > 8_000_000 && kept.length > 1) {
    kept = kept.slice(1);
    value = JSON.stringify(kept);
  }
  if (env.OPENSLIDE_KV)
    await env.OPENSLIDE_KV.put(historyKey(id), value, { expirationTtl: 7 * 24 * 3600 });
  else await kvPut(env, historyKey(id), value);
}

async function openDeck(env: Env, id: string, user: User): Promise<SlideDeck> {
  if (!id) throw new Error('Pass the presentation id.');
  const perm = await canUserEditSlide(env, id, user ?? null);
  if (!perm.allowed)
    throw new Error(perm.reason || 'Permission denied: This presentation belongs to another user.');
  const deck = await getSlide(env, id);
  if (!deck) throw new Error(`Presentation "${id}" not found.`);
  return deck;
}

async function commit(env: Env, deck: SlideDeck, path: string, before: string, after: string) {
  writeDeckFiles(deck, { [path]: after });
  await saveSlide(env, deck);
  const history = await loadHistory(env, deck.id);
  history.push({ at: new Date().toISOString(), path, before, after: readDeckFile(deck, path) });
  await saveHistory(env, deck.id, history);
}

function fileExists(deck: SlideDeck, path: string) {
  return listDeckFiles(deck).some((f) => f.path === path);
}

export function isFileTool(name: string) {
  return FILE_TOOL_NAMES.has(name);
}

export async function runFileTool(
  name: string,
  args: Record<string, any>,
  env: Env,
  origin: string,
  user: User,
  token: string | undefined,
): Promise<string | { content: unknown[] }> {
  const deck = await openDeck(env, String(args.id ?? ''), user);
  const kind = deck.renderMode === 'compiled' ? 'compiled TSX deck' : 'template deck';

  switch (name) {
    case 'list_slide_files': {
      const files = listDeckFiles(deck);
      const pages = deck.renderMode === 'compiled' ? deck.pageCount : deck.pages.length;
      return [
        `${deck.meta?.title ?? deck.id} · ${kind} · ${pages ?? '?'} pages`,
        '',
        ...files.map((f) => `${f.path}\t${f.lines} lines\t${f.role}`),
      ].join('\n');
    }

    case 'read_slide_file': {
      const path = normalizePath(args.path);
      const text = readDeckFile(deck, path);
      const view = numbered(text, args.offset ?? 1, args.limit ?? 2000);
      const more =
        view.end < view.total
          ? `\n\n[showing lines ${view.start}-${view.end} of ${view.total}; pass offset ${view.end + 1} to continue]`
          : '';
      return `${view.body}${more}`;
    }

    case 'edit_slide_file': {
      const path = normalizePath(args.path);
      const edits: Replacement[] = Array.isArray(args.edits)
        ? args.edits
        : [{ old_string: args.old_string, new_string: args.new_string, replace_all: args.replace_all }];
      if (!edits.length) throw new Error('Pass old_string and new_string, or edits[].');
      const before = readDeckFile(deck, path);
      const after = replaceInText(before, edits, path);
      await commit(env, deck, path, before, after);
      const saved = readDeckFile(deck, path);
      return `Saved ${path} (${edits.length} edit${edits.length === 1 ? '' : 's'}). Changed lines:\n${changeSnippet(before, saved)}\n\nCall preview_slide to look at the result.`;
    }

    case 'write_slide_file': {
      const path = normalizePath(args.path);
      if (typeof args.content !== 'string') throw new Error('Pass content as a string.');
      const existed = fileExists(deck, path);
      const before = existed ? readDeckFile(deck, path) : '';
      await commit(env, deck, path, before, args.content);
      return `${existed ? 'Replaced' : 'Created'} ${path} (${args.content.split('\n').length} lines). ${existed ? '' : 'Import it from the entry file to use it. '}Call preview_slide to look at the result.`;
    }

    case 'grep_slide_files': {
      const found = grepDeck(deck, String(args.pattern ?? ''), {
        path: args.path,
        ignoreCase: !!args.ignore_case,
        context: args.context,
      });
      if (!found.matches) return 'No matches.';
      return `${found.text}${found.truncated ? '\n\n[more matches not shown; narrow the pattern or path]' : ''}`;
    }

    case 'undo_slide_edit': {
      const history = await loadHistory(env, deck.id);
      const last = history.pop();
      if (!last) return 'Nothing to undo: no file edits from this tool are recorded for this deck.';
      const current = fileExists(deck, last.path) ? readDeckFile(deck, last.path) : '';
      if (current !== last.after)
        throw new Error(
          `${last.path} has changed since that edit, so it was not undone. Read it again and edit it instead.`,
        );
      writeDeckFiles(deck, { [last.path]: last.before });
      await saveSlide(env, deck);
      await saveHistory(env, deck.id, history);
      return `Undid the ${last.at} edit to ${last.path}. Changed lines:\n${changeSnippet(current, readDeckFile(deck, last.path))}`;
    }

    case 'preview_slide': {
      if (!token)
        throw new Error('Preview needs the bearer token this MCP session was opened with.');
      const total = deck.renderMode === 'compiled' ? (deck.pageCount ?? 0) : deck.pages.length;
      const page = Math.floor(Number(args.page ?? 1));
      if (!Number.isInteger(page) || page < 1 || (total && page > total))
        throw new Error(`page must be between 1 and ${total}.`);
      const step =
        args.step === undefined || args.step === null ? undefined : Math.max(0, Math.floor(args.step));
      let region: { x: number; y: number; width: number; height: number } | undefined;
      if (args.region) {
        const { x, y, width, height } = args.region;
        const nums = [x, y, width, height].map(Number);
        if (nums.some((n) => !Number.isFinite(n)) || nums[2] < 8 || nums[3] < 8)
          throw new Error('region needs numeric x, y, width and height (at least 8px).');
        const left = Math.max(0, Math.min(1912, nums[0]));
        const top = Math.max(0, Math.min(1072, nums[1]));
        region = {
          x: left,
          y: top,
          width: Math.min(1920 - left, nums[2]),
          height: Math.min(1080 - top, nums[3]),
        };
      }
      const shot = await previewSlide(env, origin, token, deck, { page, step, region });
      return { content: [shot.image, { type: 'text', text: shot.text }] };
    }
  }
  throw new Error(`Unknown tool ${name}`);
}
