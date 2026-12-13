import {
  extractSlideMeta,
  mimeForFilename,
  parseCreatedAtMs,
  parseThemeFrontmatter,
  SLIDE_ID_RE,
} from '@open-slide/core/hosting';
import { CompileError, type DeckCompiler } from './compile.ts';
import type { FileInfo, SqlFileStore } from './files.ts';

const ENTRY_NAMES = ['index.tsx', 'index.jsx', 'index.ts', 'index.js'];
const DEMO_EXTENSIONS = ['.demo.tsx', '.demo.jsx', '.demo.ts', '.demo.js'];
const SERVED_ROOTS = ['slides/', 'themes/', 'assets/'];
const THEME_ID_RE = /^[a-z0-9][a-z0-9-_]*$/i;

export type DeckSummary = { id: string; entry: string; theme?: string; createdAt?: number };

const noStore = { 'cache-control': 'no-store' };

/** Opened directly, an uploaded SVG or HTML file must not run as the app. */
export const FILE_CSP =
  "sandbox; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:";

export function jsonResponse(status: number, body: unknown, headers: HeadersInit = {}): Response {
  return Response.json(body, { status, headers: { ...noStore, ...headers } });
}

export function fileUrl(file: FileInfo): string {
  const path = file.path.split('/').map(encodeURIComponent).join('/');
  return `/__hosted/files/${path}?v=${file.mtime.toString(36)}`;
}

export function deckEntry(files: SqlFileStore, slideId: string): string | null {
  if (!SLIDE_ID_RE.test(slideId)) return null;
  for (const name of ENTRY_NAMES) {
    const path = `slides/${slideId}/${name}`;
    if (files.info(path)) return path;
  }
  return null;
}

export function listDecks(files: SqlFileStore): DeckSummary[] {
  const ids = new Set<string>();
  for (const file of files.list('slides/')) {
    const parts = file.path.split('/');
    if (parts.length === 3 && ENTRY_NAMES.includes(parts[2])) ids.add(parts[1]);
  }
  return [...ids].sort().flatMap((id) => {
    const entry = deckEntry(files, id);
    if (!entry) return [];
    const meta = extractSlideMeta(files.getText(entry) ?? '');
    const createdAt = parseCreatedAtMs(meta.createdAt);
    return [
      {
        id,
        entry,
        ...(meta.theme ? { theme: meta.theme } : {}),
        ...(createdAt !== null ? { createdAt } : {}),
      },
    ];
  });
}

function themeDemo(files: SqlFileStore, id: string): string | null {
  for (const ext of DEMO_EXTENSIONS) {
    if (files.info(`themes/${id}${ext}`)) return `themes/${id}${ext}`;
  }
  return null;
}

export function listThemes(files: SqlFileStore) {
  return files
    .list('themes/')
    .filter((f) => /^themes\/[^/]+\.md$/.test(f.path))
    .map((f) => {
      const id = f.path.slice('themes/'.length, -'.md'.length);
      const { fm, body } = parseThemeFrontmatter(files.getText(f.path) ?? '', id);
      return {
        id,
        name: fm.name,
        description: fm.description,
        mode: fm.mode,
        file: f.path,
        body,
        hasDemo: themeDemo(files, id) !== null,
      };
    });
}

function bundleResponse(compiler: DeckCompiler, entry: string): Response {
  try {
    return jsonResponse(200, compiler.bundle(entry));
  } catch (err) {
    if (err instanceof CompileError) return jsonResponse(422, { error: err.info });
    throw err;
  }
}

/** `/__hosted/*`: what a hosted build of the app loads instead of Vite's modules. */
export function hostedRoute(
  files: SqlFileStore,
  compiler: DeckCompiler,
  request: Request,
  url: URL,
): Response | null {
  if (!url.pathname.startsWith('/__hosted/')) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse(405, { error: 'method not allowed' });
  }
  const rest = url.pathname.slice('/__hosted/'.length);

  if (rest === 'slides') {
    return jsonResponse(200, {
      slides: listDecks(files).map(({ entry: _entry, ...deck }) => deck),
    });
  }
  const deck = rest.match(/^slides\/([^/]+)\/module$/);
  if (deck) {
    const entry = deckEntry(files, decodeURIComponent(deck[1]));
    if (!entry) return jsonResponse(404, { error: 'slide not found' });
    return bundleResponse(compiler, entry);
  }
  if (rest === 'themes') return jsonResponse(200, { themes: listThemes(files) });
  const theme = rest.match(/^themes\/([^/]+)\/demo$/);
  if (theme) {
    const id = decodeURIComponent(theme[1]);
    const entry = THEME_ID_RE.test(id) ? themeDemo(files, id) : null;
    if (!entry) return jsonResponse(404, { error: 'theme demo not found' });
    return bundleResponse(compiler, entry);
  }
  if (rest.startsWith('files/')) {
    const path = rest.slice('files/'.length).split('/').map(decodeURIComponent).join('/');
    if (!SERVED_ROOTS.some((root) => path.startsWith(root)) || path.split('/').includes('..')) {
      return jsonResponse(404, { error: 'not found' });
    }
    const data = files.get(path);
    if (!data) return jsonResponse(404, { error: 'not found' });
    return new Response(request.method === 'HEAD' ? null : data, {
      headers: {
        'content-type': mimeForFilename(path),
        'x-content-type-options': 'nosniff',
        'content-security-policy': FILE_CSP,
        'cache-control': url.searchParams.has('v')
          ? 'private, max-age=31536000, immutable'
          : 'no-cache',
      },
    });
  }
  return jsonResponse(404, { error: 'not found' });
}
