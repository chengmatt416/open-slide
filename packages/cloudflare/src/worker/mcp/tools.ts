import { mimeForFilename, SLIDE_ID_RE } from '@open-slide/core/hosting';
import { b64url, fromB64url } from '../auth/crypto.ts';
import type { User } from '../auth/store.ts';
import { CompileError, type DeckCompiler, type ImportProblem } from '../compile.ts';
import { MAX_FILE_BYTES, type SqlFileStore } from '../files.ts';
import { deckEntry, listDecks } from '../hosted.ts';
import { guide, guideTopics } from './guide.ts';

const ROOTS = ['slides', 'themes', 'assets'];
const TEXT_RE = /\.(tsx|ts|jsx|js|mjs|cjs|json|md|mdx|css|svg|txt|html|csv|ya?ml)$/i;
const IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_LINE = 2000;
const DEFAULT_LIMIT = 2000;
const GREP_MAX_FILE = 1024 * 1024;

export type CurrentViewReport = Record<string, unknown> & { slideId: string; pageNumber: number };

export type ToolContext = {
  user: User;
  actor: string;
  origin: string;
  files: SqlFileStore;
  compiler: DeckCompiler;
  api(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; data: Record<string, unknown> }>;
  currentView(): CurrentViewReport | null;
  screenshot(input: { slideId: string; page: number; step?: number }): Promise<{
    data: Uint8Array;
    mimeType: string;
  }>;
  fetch: typeof fetch;
};

export type Content =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export type ToolResult = { content: Content[]; isError?: boolean };

type Schema = Record<string, unknown>;

export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Schema;
  annotations: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | string>;
};

export class ToolError extends Error {}

const text = (value: string): ToolResult => ({ content: [{ type: 'text', text: value }] });

function object(properties: Record<string, Schema>, required: string[] = []): Schema {
  return { type: 'object', properties, required, additionalProperties: false };
}

const stringArg = (description: string): Schema => ({ type: 'string', description });

function arg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string') throw new ToolError(`"${key}" must be a string.`);
  return value;
}

function optionalArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new ToolError(`"${key}" must be a string.`);
  return value;
}

function intArg(args: Record<string, unknown>, key: string, fallback: number): number {
  const value = args[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value))
    throw new ToolError(`"${key}" must be a whole number.`);
  return value;
}

/** A workspace path, normalised and kept inside slides/, themes/ or assets/. */
export function workspacePath(input: string, allowRoot = false): string {
  const parts: string[] = [];
  for (const part of input.trim().replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') throw new ToolError('Paths can’t go above the workspace root.');
    parts.push(part);
  }
  if (parts.length === 0 && allowRoot) return '';
  if (!ROOTS.includes(parts[0] ?? '')) {
    throw new ToolError(`Paths must start with slides/, themes/ or assets/ (got "${input}").`);
  }
  return parts.join('/');
}

function slideIdArg(args: Record<string, unknown>): string {
  const id = arg(args, 'slide_id');
  if (!SLIDE_ID_RE.test(id)) throw new ToolError(`"${id}" is not a valid deck id.`);
  return id;
}

function isDirectory(files: SqlFileStore, path: string): boolean {
  return path === '' || files.list(`${path}/`).length > 0;
}

function notFound(files: SqlFileStore, path: string): ToolError {
  const name = path.split('/').pop() ?? path;
  const similar = files
    .list('')
    .filter(
      (f) =>
        f.path.endsWith(`/${name}`) ||
        f.path.split('/').pop()?.toLowerCase() === name.toLowerCase(),
    )
    .slice(0, 5)
    .map((f) => f.path);
  const hint = similar.length ? ` Did you mean ${similar.join(', ')}?` : '';
  return new ToolError(`File not found: ${path}.${hint}`);
}

function readText(files: SqlFileStore, path: string): string {
  const info = files.info(path);
  if (!info) {
    if (isDirectory(files, path)) throw new ToolError(`${path} is a directory. Use list_files.`);
    throw notFound(files, path);
  }
  if (!TEXT_RE.test(path)) throw new ToolError(`${path} is a binary file.`);
  return files.getText(path) ?? '';
}

function numbered(lines: string[], first: number): string {
  return lines
    .map((line, i) => {
      const clipped =
        line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}… [line truncated]` : line;
      return `${String(first + i).padStart(6)}\t${clipped}`;
    })
    .join('\n');
}

/** Glob syntax (`**`, `*`, `?`, `{a,b}`) as a regular expression over whole paths. */
export function globToRegExp(pattern: string): RegExp {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      const slash = pattern[i + 2] === '/';
      out += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else if (c === '{') {
      const end = pattern.indexOf('}', i);
      if (end === -1) out += '\\{';
      else {
        out += `(?:${pattern
          .slice(i + 1, end)
          .split(',')
          .map((alt) => alt.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
          .join('|')})`;
        i = end;
      }
    } else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

function describeProblems(problems: ImportProblem[]): string {
  return problems
    .map((p) =>
      p.reason === 'package'
        ? `- ${p.file} imports "${p.specifier}", which hosted decks can’t load. Use react, react-dom, @open-slide/core or a workspace file.`
        : `- ${p.file} imports "${p.specifier}", which doesn’t exist.`,
    )
    .join('\n');
}

function describeCompileError(err: CompileError): string {
  const { file, loc, message, frame } = err.info;
  return `${file}${loc ? `:${loc.line}:${loc.column + 1}` : ''}: ${message}${frame ? `\n\n${frame}` : ''}`;
}

function checkEntry(ctx: ToolContext, entry: string): { ok: boolean; report: string } {
  const problems: ImportProblem[] = [];
  try {
    const bundle = ctx.compiler.bundle(entry, problems);
    if (problems.length)
      return { ok: false, report: `Import problems:\n${describeProblems(problems)}` };
    const counts = [
      `${Object.keys(bundle.modules).length} module(s)`,
      `${Object.keys(bundle.styles).length} stylesheet(s)`,
      `${Object.keys(bundle.assets).length} asset(s)`,
    ];
    if (!/\bexports\.\s*default\s*=/.test(bundle.modules[entry] ?? '')) {
      return {
        ok: false,
        report: `${entry} has no default export. Export an array of page components.`,
      };
    }
    return { ok: true, report: `${entry} compiles (${counts.join(', ')}).` };
  } catch (err) {
    if (err instanceof CompileError) return { ok: false, report: describeCompileError(err) };
    throw err;
  }
}

function entryFor(ctx: ToolContext, path: string): string | null {
  const deck = path.match(/^slides\/([^/]+)\/(.+)$/);
  if (deck && !deck[2].startsWith('assets/') && TEXT_RE.test(path))
    return deckEntry(ctx.files, deck[1]);
  const demo = path.match(/^themes\/[^/]+\.demo\.(tsx|jsx|ts|js)$/);
  return demo && ctx.files.info(path) ? path : null;
}

function afterWrite(ctx: ToolContext, path: string, message: string): string {
  const entry = entryFor(ctx, path);
  if (!entry) return message;
  const check = checkEntry(ctx, entry);
  return check.ok
    ? `${message}\n${check.report}`
    : `${message}\n\nThe deck no longer compiles:\n${check.report}`;
}

const toBase64 = (data: Uint8Array) => b64url(data).replace(/-/g, '+').replace(/_/g, '/');

function fromBase64(value: string): Uint8Array {
  try {
    return fromB64url(
      value.replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    );
  } catch {
    throw new ToolError('base64 is not valid base64.');
  }
}

function snippet(content: string, index: number, length: number): string {
  const before = content.slice(0, index).split('\n').length;
  const lines = content.split('\n');
  const changed = content.slice(index, index + length).split('\n').length;
  const first = Math.max(1, before - 3);
  const last = Math.min(lines.length, before + changed + 2);
  return numbered(lines.slice(first - 1, last), first);
}

function writeBytes(ctx: ToolContext, path: string, data: Uint8Array): void {
  if (isDirectory(ctx.files, path) && !ctx.files.info(path)) {
    throw new ToolError(`${path} is a directory.`);
  }
  ctx.files.put(path, data, ctx.actor);
}

function removePath(ctx: ToolContext, path: string): number {
  if (ctx.files.info(path)) {
    ctx.files.delete([path], ctx.actor);
    return 1;
  }
  const inside = ctx.files.list(`${path}/`).map((f) => f.path);
  if (inside.length === 0) throw notFound(ctx.files, path);
  ctx.files.delete(inside, ctx.actor);
  return inside.length;
}

const deckUrl = (origin: string, id: string, page?: number) =>
  `${origin}/s/${encodeURIComponent(id)}${page ? `?p=${page}` : ''}`;

export const TOOLS: Tool[] = [
  {
    name: 'guide',
    title: 'Read the authoring guide',
    description:
      'How open-slide decks are written: file layout, the 1920×1080 canvas, type scale, layout rules, assets, steps and transitions. Call this before creating or restyling slides. Topics: slide-authoring (default), create-slide, create-theme, apply-comments, current-slide, and reference/<name>.',
    inputSchema: object({ topic: stringArg('Guide topic; defaults to slide-authoring.') }),
    annotations: { readOnlyHint: true },
    async run(args) {
      const topic = optionalArg(args, 'topic') ?? 'slide-authoring';
      const body = guide(topic);
      if (!body)
        throw new ToolError(`Unknown topic "${topic}". Topics: ${guideTopics().join(', ')}.`);
      return body;
    },
  },
  {
    name: 'get_current_view',
    title: 'See what the user is looking at',
    description:
      'The deck, page and selected element the user has open in the editor right now. Call it fresh whenever they say "this slide", "this page" or "this element": they move between turns.',
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
    async run(_args, ctx) {
      const view = ctx.currentView();
      if (!view) {
        return 'The user has no deck open in the editor. Ask which deck they mean, or call list_decks.';
      }
      return JSON.stringify(
        { ...view, url: deckUrl(ctx.origin, view.slideId, view.pageNumber) },
        null,
        2,
      );
    },
  },
  {
    name: 'list_decks',
    title: 'List decks',
    description:
      'Every deck in the workspace with its title, theme, size, last change and editor link.',
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
    async run(_args, ctx) {
      const decks = listDecks(ctx.files).map((deck) => {
        const source = ctx.files.getText(deck.entry) ?? '';
        const title = source.match(/\btitle\s*:\s*(['"`])((?:(?!\1).)*)\1/)?.[2] ?? deck.id;
        const files = ctx.files.list(`slides/${deck.id}/`);
        const updated = Math.max(...files.map((f) => f.mtime));
        return {
          id: deck.id,
          title,
          theme: deck.theme ?? null,
          entry: deck.entry,
          files: files.length,
          updatedAt: new Date(updated).toISOString(),
          url: deckUrl(ctx.origin, deck.id),
        };
      });
      return decks.length ? JSON.stringify(decks, null, 2) : 'There are no decks yet.';
    },
  },
  {
    name: 'list_files',
    title: 'List files',
    description:
      'List a directory of the workspace (slides/, themes/, assets/ or anything below). Directories end in "/". Set recursive to list every file below the path.',
    inputSchema: object({
      path: stringArg('Directory to list; empty for the workspace root.'),
      recursive: { type: 'boolean', description: 'List every file below the path.' },
    }),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      const path = workspacePath(optionalArg(args, 'path') ?? '', true);
      if (path === '' && !args.recursive) {
        return ROOTS.map((root) => `${root}/`).join('\n');
      }
      if (ctx.files.info(path)) throw new ToolError(`${path} is a file. Use read_file.`);
      const prefix = path ? `${path}/` : '';
      const files = ctx.files.list(prefix).filter((f) => ROOTS.includes(f.path.split('/')[0]));
      if (files.length === 0) throw notFound(ctx.files, path);
      if (args.recursive) {
        return files
          .slice(0, 2000)
          .map((f) => `${f.path}  (${f.size} B)`)
          .join('\n');
      }
      const entries = new Map<string, string>();
      for (const f of files) {
        const rest = f.path.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash === -1) entries.set(rest, `${rest}  (${f.size} B)`);
        else entries.set(`${rest.slice(0, slash)}/`, `${rest.slice(0, slash)}/`);
      }
      return [...entries.keys()]
        .sort()
        .map((k) => entries.get(k))
        .join('\n');
    },
  },
  {
    name: 'read_file',
    title: 'Read a file',
    description:
      'Read a text file with line numbers (like cat -n), or see an image. For long files pass offset (first line, 1-based) and limit.',
    inputSchema: object(
      {
        path: stringArg('File path, e.g. slides/intro/index.tsx'),
        offset: { type: 'integer', description: 'First line to read, from 1.' },
        limit: { type: 'integer', description: 'How many lines to read.' },
      },
      ['path'],
    ),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      const path = workspacePath(arg(args, 'path'));
      const info = ctx.files.info(path);
      if (info && IMAGE_RE.test(path)) {
        if (info.size > MAX_IMAGE_BYTES)
          return `${path} is an image of ${info.size} bytes, too large to show.`;
        const data = ctx.files.get(path) as Uint8Array;
        return {
          content: [
            { type: 'text', text: `${path} (${info.size} bytes)` },
            { type: 'image', data: toBase64(data), mimeType: mimeForFilename(path) },
          ],
        };
      }
      if (info && !TEXT_RE.test(path)) {
        return `${path} is a binary file (${mimeForFilename(path)}, ${info.size} bytes).`;
      }
      const content = readText(ctx.files, path);
      if (content === '') return `${path} is empty.`;
      const lines = content.split('\n');
      const offset = Math.max(1, intArg(args, 'offset', 1));
      const limit = Math.max(1, intArg(args, 'limit', DEFAULT_LIMIT));
      if (offset > lines.length) throw new ToolError(`${path} has only ${lines.length} lines.`);
      const shown = lines.slice(offset - 1, offset - 1 + limit);
      const rest = lines.length - (offset - 1 + shown.length);
      return (
        numbered(shown, offset) +
        (rest > 0 ? `\n… ${rest} more line(s); read on with offset ${offset + shown.length}.` : '')
      );
    },
  },
  {
    name: 'write_file',
    title: 'Write a file',
    description:
      'Create or overwrite a file. Pass text as content, or binary data as base64. Read a file before overwriting it. Writing slides/<id>/index.tsx creates that deck. Saving a deck file also compiles it and reports any error.',
    inputSchema: object(
      {
        path: stringArg('File path, e.g. slides/q3-review/index.tsx'),
        content: stringArg('The whole new text of the file.'),
        base64: stringArg('Binary content, base64-encoded, instead of content.'),
      },
      ['path'],
    ),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const path = workspacePath(arg(args, 'path'));
      const content = optionalArg(args, 'content');
      const base64 = optionalArg(args, 'base64');
      if ((content === undefined) === (base64 === undefined)) {
        throw new ToolError('Pass exactly one of content or base64.');
      }
      let data: Uint8Array;
      if (content !== undefined) data = new TextEncoder().encode(content);
      else data = fromBase64(base64 as string);
      const existed = !!ctx.files.info(path);
      writeBytes(ctx, path, data);
      return afterWrite(
        ctx,
        path,
        `${existed ? 'Updated' : 'Created'} ${path} (${data.length} bytes).`,
      );
    },
  },
  {
    name: 'edit_file',
    title: 'Edit a file',
    description:
      'Replace exact text in a file. old_string must match once (include surrounding lines to make it unique) unless replace_all is set. Pass edits to make several replacements in one go; they apply in order and all-or-nothing. Saving a deck file also compiles it and reports any error.',
    inputSchema: object(
      {
        path: stringArg('File path.'),
        old_string: stringArg('Exact text to replace.'),
        new_string: stringArg('Replacement text.'),
        replace_all: { type: 'boolean', description: 'Replace every occurrence.' },
        edits: {
          type: 'array',
          description: 'Several replacements, applied in order.',
          items: object(
            {
              old_string: { type: 'string' },
              new_string: { type: 'string' },
              replace_all: { type: 'boolean' },
            },
            ['old_string', 'new_string'],
          ),
        },
      },
      ['path'],
    ),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const path = workspacePath(arg(args, 'path'));
      const edits = Array.isArray(args.edits)
        ? (args.edits as Record<string, unknown>[])
        : [
            {
              old_string: args.old_string,
              new_string: args.new_string,
              replace_all: args.replace_all,
            },
          ];
      if (edits.length === 0) throw new ToolError('Pass old_string and new_string, or edits.');
      let content = readText(ctx.files, path);
      let first = -1;
      let firstLength = 0;
      let replaced = 0;
      edits.forEach((edit, i) => {
        const label = edits.length > 1 ? `Edit ${i + 1}: ` : '';
        const oldString = arg(edit, 'old_string');
        const newString = arg(edit, 'new_string');
        if (oldString === newString)
          throw new ToolError(`${label}old_string and new_string are the same.`);
        if (oldString === '') {
          if (content !== '')
            throw new ToolError(
              `${label}old_string is empty; only an empty file can be filled that way.`,
            );
          content = newString;
          replaced += 1;
          first = 0;
          firstLength = newString.length;
          return;
        }
        const count = content.split(oldString).length - 1;
        if (count === 0) {
          throw new ToolError(
            `${label}old_string was not found in ${path}. Read the file again; whitespace and quotes must match exactly.`,
          );
        }
        if (count > 1 && edit.replace_all !== true) {
          throw new ToolError(
            `${label}old_string matches ${count} places in ${path}. Include more surrounding text, or set replace_all.`,
          );
        }
        const at = content.indexOf(oldString);
        content =
          edit.replace_all === true
            ? content.split(oldString).join(newString)
            : content.slice(0, at) + newString + content.slice(at + oldString.length);
        replaced += edit.replace_all === true ? count : 1;
        if (first === -1) {
          first = at;
          firstLength = newString.length;
        }
      });
      ctx.files.put(path, new TextEncoder().encode(content), ctx.actor);
      const message = `Edited ${path} (${replaced} replacement${replaced === 1 ? '' : 's'}):\n${snippet(content, first, firstLength)}`;
      return afterWrite(ctx, path, message);
    },
  },
  {
    name: 'delete_file',
    title: 'Delete a file or folder',
    description:
      'Delete a file, or a folder and everything in it (for example a whole deck, slides/<id>). It can be brought back with restore_file for text files.',
    inputSchema: object({ path: stringArg('File or folder path.') }, ['path']),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const path = workspacePath(arg(args, 'path'));
      if (ROOTS.includes(path)) throw new ToolError(`Refusing to delete all of ${path}/.`);
      const count = removePath(ctx, path);
      return `Deleted ${path}${count > 1 ? ` (${count} files)` : ''}.`;
    },
  },
  {
    name: 'move_file',
    title: 'Move or rename',
    description:
      'Move or rename a file or folder. Fails if the destination exists. Update imports that point at the old path.',
    inputSchema: object({ from: stringArg('Current path.'), to: stringArg('New path.') }, [
      'from',
      'to',
    ]),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const from = workspacePath(arg(args, 'from'));
      const to = workspacePath(arg(args, 'to'));
      if (from === to) throw new ToolError('from and to are the same.');
      if (ctx.files.info(to) || ctx.files.list(`${to}/`).length > 0)
        throw new ToolError(`${to} already exists.`);
      if (to.startsWith(`${from}/`)) throw new ToolError('Can’t move a folder inside itself.');
      const file = ctx.files.get(from);
      if (file) {
        ctx.files.put(to, file, ctx.actor);
        ctx.files.delete([from], ctx.actor);
        return `Moved ${from} to ${to}.`;
      }
      const inside = ctx.files.list(`${from}/`);
      if (inside.length === 0) throw notFound(ctx.files, from);
      for (const f of inside) {
        ctx.files.put(
          `${to}/${f.path.slice(from.length + 1)}`,
          ctx.files.get(f.path) as Uint8Array,
          ctx.actor,
        );
      }
      ctx.files.delete(
        inside.map((f) => f.path),
        ctx.actor,
      );
      return `Moved ${from}/ to ${to}/ (${inside.length} files).`;
    },
  },
  {
    name: 'glob',
    title: 'Find files by pattern',
    description: 'Find files matching a glob such as slides/**/*.tsx or themes/*.md, newest first.',
    inputSchema: object({ pattern: stringArg('Glob pattern.') }, ['pattern']),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      const pattern = arg(args, 'pattern').replace(/^\.?\//, '');
      const re = globToRegExp(pattern);
      const hits = ctx.files
        .list('')
        .filter((f) => ROOTS.includes(f.path.split('/')[0]) && re.test(f.path))
        .sort((a, b) => b.mtime - a.mtime);
      if (hits.length === 0) return `No files match ${pattern}.`;
      return (
        hits
          .slice(0, 500)
          .map((f) => f.path)
          .join('\n') + (hits.length > 500 ? `\n… and ${hits.length - 500} more.` : '')
      );
    },
  },
  {
    name: 'grep',
    title: 'Search file contents',
    description:
      'Search text files with a JavaScript regular expression. output_mode: files_with_matches (default), content (matching lines with line numbers) or count.',
    inputSchema: object(
      {
        pattern: stringArg('Regular expression.'),
        path: stringArg('Folder or file to search; defaults to the whole workspace.'),
        glob: stringArg('Only files matching this glob, e.g. **/*.tsx'),
        ignore_case: { type: 'boolean' },
        output_mode: { type: 'string', enum: ['files_with_matches', 'content', 'count'] },
        context: {
          type: 'integer',
          description: 'Lines of context around each match (content mode).',
        },
        head_limit: { type: 'integer', description: 'Stop after this many output lines.' },
      },
      ['pattern'],
    ),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      let re: RegExp;
      try {
        re = new RegExp(arg(args, 'pattern'), args.ignore_case === true ? 'i' : '');
      } catch (err) {
        throw new ToolError(`Invalid regular expression: ${(err as Error).message}`);
      }
      const scope = workspacePath(optionalArg(args, 'path') ?? '', true);
      const glob = optionalArg(args, 'glob');
      const globRe = glob ? globToRegExp(glob.replace(/^\.?\//, '')) : null;
      const mode = optionalArg(args, 'output_mode') ?? 'files_with_matches';
      const context = Math.max(0, Math.min(10, intArg(args, 'context', 0)));
      const limit = Math.max(1, intArg(args, 'head_limit', 250));
      const out: string[] = [];
      const candidates = ctx.files
        .list(scope && !ctx.files.info(scope) ? `${scope}/` : scope)
        .filter(
          (f) =>
            ROOTS.includes(f.path.split('/')[0]) &&
            TEXT_RE.test(f.path) &&
            f.size <= GREP_MAX_FILE &&
            (!globRe || globRe.test(f.path) || globRe.test(f.path.split('/').pop() ?? '')),
        );
      for (const file of candidates) {
        if (out.length >= limit) break;
        const lines = (ctx.files.getText(file.path) ?? '').split('\n');
        const matches = lines.flatMap((line, i) => (re.test(line) ? [i] : []));
        if (matches.length === 0) continue;
        if (mode === 'files_with_matches') out.push(file.path);
        else if (mode === 'count') out.push(`${file.path}:${matches.length}`);
        else {
          const shown = new Set<number>();
          for (const m of matches) {
            for (
              let i = Math.max(0, m - context);
              i <= Math.min(lines.length - 1, m + context);
              i++
            )
              shown.add(i);
          }
          for (const i of [...shown].sort((a, b) => a - b)) {
            out.push(
              `${file.path}:${i + 1}${matches.includes(i) ? ':' : '-'}${lines[i].slice(0, MAX_LINE)}`,
            );
          }
        }
      }
      if (out.length === 0) return 'No matches.';
      return (
        out.slice(0, limit).join('\n') +
        (out.length > limit ? '\n… more results; narrow the search.' : '')
      );
    },
  },
  {
    name: 'check_deck',
    title: 'Compile a deck',
    description:
      'Compile a deck (or a theme demo) the way the editor will, and report syntax errors and imports that won’t load. Run it after editing a deck.',
    inputSchema: object({
      slide_id: stringArg('Deck id (the folder under slides/).'),
      theme_id: stringArg('Theme id, to check themes/<id>.demo.tsx instead.'),
    }),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      const themeId = optionalArg(args, 'theme_id');
      let entry: string | null;
      if (themeId) {
        entry =
          ['.demo.tsx', '.demo.jsx', '.demo.ts', '.demo.js']
            .map((ext) => `themes/${themeId}${ext}`)
            .find((p) => ctx.files.info(p)) ?? null;
        if (!entry) throw new ToolError(`Theme ${themeId} has no demo file.`);
      } else {
        const id = slideIdArg(args);
        entry = deckEntry(ctx.files, id);
        if (!entry) throw new ToolError(`There is no deck "${id}". Call list_decks.`);
      }
      const check = checkEntry(ctx, entry);
      if (!check.ok) throw new ToolError(check.report);
      return `${check.report} Use screenshot to see how a page renders.`;
    },
  },
  {
    name: 'screenshot',
    title: 'Screenshot a page',
    description:
      'Render one page of a deck in a real browser and return the image, including any render error shown on the page.',
    inputSchema: object(
      {
        slide_id: stringArg('Deck id.'),
        page: { type: 'integer', description: 'Page number, from 1. Defaults to 1.' },
        step: {
          type: 'integer',
          description: 'For pages with steps: how many steps are revealed.',
        },
      },
      ['slide_id'],
    ),
    annotations: { readOnlyHint: true, openWorldHint: true },
    async run(args, ctx) {
      const slideId = slideIdArg(args);
      if (!deckEntry(ctx.files, slideId)) throw new ToolError(`There is no deck "${slideId}".`);
      const page = Math.max(1, intArg(args, 'page', 1));
      const step = args.step === undefined ? undefined : Math.max(0, intArg(args, 'step', 0));
      const shot = await ctx.screenshot({ slideId, page, step });
      return {
        content: [
          {
            type: 'text',
            text: `${slideId}, page ${page}${step !== undefined ? `, step ${step}` : ''}:`,
          },
          { type: 'image', data: toBase64(shot.data), mimeType: shot.mimeType },
        ],
      };
    },
  },
  {
    name: 'manage_deck',
    title: 'Duplicate, delete or retitle a deck',
    description:
      'duplicate copies a deck (optionally to new_id); delete removes it; retitle changes the title shown in the editor. To create a deck, write slides/<id>/index.tsx with write_file.',
    inputSchema: object(
      {
        action: { type: 'string', enum: ['duplicate', 'delete', 'retitle'] },
        slide_id: stringArg('Deck id.'),
        new_id: stringArg('For duplicate: the copy’s id.'),
        title: stringArg('For retitle: the new title.'),
      },
      ['action', 'slide_id'],
    ),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const id = slideIdArg(args);
      const action = arg(args, 'action');
      const path = `/__slides/${encodeURIComponent(id)}`;
      let res: { status: number; data: Record<string, unknown> };
      if (action === 'duplicate')
        res = await ctx.api('POST', `${path}/duplicate`, { newId: optionalArg(args, 'new_id') });
      else if (action === 'delete') res = await ctx.api('DELETE', path);
      else if (action === 'retitle')
        res = await ctx.api('PATCH', path, { name: arg(args, 'title') });
      else throw new ToolError('action must be duplicate, delete or retitle.');
      if (res.status >= 400)
        throw new ToolError(String(res.data.error ?? `Failed (${res.status}).`));
      if (action === 'duplicate')
        return `Duplicated ${id} to ${res.data.slideId}: ${deckUrl(ctx.origin, String(res.data.slideId))}`;
      return action === 'delete' ? `Deleted ${id}.` : `Retitled ${id} to “${arg(args, 'title')}”.`;
    },
  },
  {
    name: 'list_comments',
    title: 'List comments on a deck',
    description:
      'Comments people left on a deck in the editor, with the note, the page and the source line of the element they refer to. Follow the apply-comments guide to act on them.',
    inputSchema: object({ slide_id: stringArg('Deck id.') }, ['slide_id']),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      const id = slideIdArg(args);
      const res = await ctx.api('GET', `/__comments?slideId=${encodeURIComponent(id)}`);
      if (res.status >= 400)
        throw new ToolError(String(res.data.error ?? `Failed (${res.status}).`));
      const comments = (res.data.comments as unknown[]) ?? [];
      return comments.length ? JSON.stringify(comments, null, 2) : `No comments on ${id}.`;
    },
  },
  {
    name: 'resolve_comment',
    title: 'Remove a comment',
    description: 'Remove a comment marker from a deck once you have applied it.',
    inputSchema: object(
      { slide_id: stringArg('Deck id.'), comment_id: stringArg('Comment id, like c-1a2b3c4d.') },
      ['slide_id', 'comment_id'],
    ),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const id = slideIdArg(args);
      const comment = arg(args, 'comment_id');
      const res = await ctx.api(
        'DELETE',
        `/__comments/${encodeURIComponent(comment)}?slideId=${encodeURIComponent(id)}`,
      );
      if (res.status >= 400)
        throw new ToolError(String(res.data.error ?? `Failed (${res.status}).`));
      return `Removed ${comment} from ${id}.`;
    },
  },
  {
    name: 'import_asset',
    title: 'Add an image or file',
    description:
      'Save an image, font or other file into a deck’s assets (slides/<id>/assets/<name>) or the shared assets/ folder, downloaded from a URL or given as base64. Returns how to import it.',
    inputSchema: object(
      {
        to: stringArg('Destination, e.g. slides/intro/assets/hero.jpg or assets/logo.svg'),
        url: stringArg('An http(s) URL to download.'),
        base64: stringArg('The file’s bytes, base64-encoded.'),
      },
      ['to'],
    ),
    annotations: { destructiveHint: true, openWorldHint: true },
    async run(args, ctx) {
      const to = workspacePath(arg(args, 'to'));
      const match = to.match(/^slides\/([^/]+)\/assets\/([^/]+)$/) ?? to.match(/^assets\/([^/]+)$/);
      if (!match) throw new ToolError('to must be slides/<id>/assets/<name> or assets/<name>.');
      const scope = match.length === 3 ? match[1] : '@global';
      const name = match[match.length - 1];
      const url = optionalArg(args, 'url');
      const base64 = optionalArg(args, 'base64');
      if ((url === undefined) === (base64 === undefined))
        throw new ToolError('Pass exactly one of url or base64.');
      let data: Uint8Array;
      if (url !== undefined) {
        if (!/^https?:\/\//i.test(url))
          throw new ToolError('url must start with http:// or https://');
        const res = await ctx.fetch(url, { redirect: 'follow' });
        if (!res.ok) throw new ToolError(`Downloading ${url} failed: HTTP ${res.status}.`);
        const length = Number(res.headers.get('content-length') ?? 0);
        if (length > MAX_FILE_BYTES) throw new ToolError('That file is larger than 25 MB.');
        data = new Uint8Array(await res.arrayBuffer());
      } else {
        data = fromBase64(base64 as string);
      }
      if (data.length > MAX_FILE_BYTES) throw new ToolError('That file is larger than 25 MB.');
      const res = await ctx.api(
        'POST',
        `/__assets/${encodeURIComponent(scope)}/${encodeURIComponent(name)}`,
        data,
      );
      if (res.status >= 400)
        throw new ToolError(String(res.data.error ?? `Saving failed (${res.status}).`));
      const saved = typeof res.data.name === 'string' ? res.data.name : name;
      const where = scope === '@global' ? `assets/${saved}` : `slides/${scope}/assets/${saved}`;
      const from = scope === '@global' ? `@assets/${saved}` : `./assets/${saved}`;
      const ident = saved
        .replace(/\.[^.]+$/, '')
        .replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string) => (c ? c.toUpperCase() : ''))
        .replace(/^\d/, '_$&');
      return `Saved ${where} (${data.length} bytes). Import it with:\nimport ${ident || 'asset'} from '${from}';`;
    },
  },
  {
    name: 'file_history',
    title: 'Show a file’s history',
    description:
      'Earlier versions of a text file, newest first: who changed it and when. Pass a revision id to restore_file to go back.',
    inputSchema: object({ path: stringArg('File path.') }, ['path']),
    annotations: { readOnlyHint: true },
    async run(args, ctx) {
      const path = workspacePath(arg(args, 'path'));
      const revisions = ctx.files.revisions(path);
      if (revisions.length === 0) return `${path} has no saved history.`;
      return [
        `Versions of ${path} as they were before each change:`,
        ...revisions.map(
          (r) =>
            `#${r.id}  ${new Date(r.at).toISOString()}  changed by ${r.actor}  ${
              r.size === null ? '(the file did not exist yet)' : `(${r.size} bytes)`
            }`,
        ),
      ].join('\n');
    },
  },
  {
    name: 'restore_file',
    title: 'Restore an earlier version',
    description:
      'Put a file back to a version from file_history. Restoring a version from before the file existed deletes it.',
    inputSchema: object(
      {
        path: stringArg('File path.'),
        revision_id: { type: 'integer', description: 'Revision id from file_history.' },
      },
      ['path', 'revision_id'],
    ),
    annotations: { destructiveHint: true },
    async run(args, ctx) {
      const path = workspacePath(arg(args, 'path'));
      const revision = ctx.files.revision(intArg(args, 'revision_id', -1));
      if (!revision || revision.path !== path)
        throw new ToolError(`No revision ${String(args.revision_id)} for ${path}.`);
      if (revision.data === null) {
        if (ctx.files.info(path)) ctx.files.delete([path], ctx.actor);
        return `Restored ${path} to before it existed (deleted it).`;
      }
      ctx.files.put(path, revision.data, ctx.actor);
      return afterWrite(ctx, path, `Restored ${path} to revision #${args.revision_id}.`);
    },
  },
];

export async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { content: [{ type: 'text', text: `Unknown tool "${name}".` }], isError: true };
  try {
    const result = await tool.run(args ?? {}, ctx);
    return typeof result === 'string' ? text(result) : result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: 'text', text: message }], isError: true };
  }
}
