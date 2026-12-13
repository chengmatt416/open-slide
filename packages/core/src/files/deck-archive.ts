import path from 'node:path';
import { unzipSync } from 'fflate';

export const ARCHIVE_MAX_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const JUNK_DIRS = new Set(['__MACOSX', 'node_modules', '.git']);
const JUNK_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

export class DeckArchiveError extends Error {}

export type DeckArchive = {
  /** Folder name of the deck inside the archive; empty when the entry sits at the root. */
  name: string;
  /** Paths relative to the deck folder. */
  files: Map<string, Uint8Array>;
};

function cleanPath(raw: string): string | null {
  const segments = raw.replace(/\\/g, '/').split('/');
  const kept: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..' || segment.includes('\0')) return null;
    kept.push(segment);
  }
  if (kept.length === 0) return null;
  const file = kept[kept.length - 1];
  if (JUNK_FILES.has(file) || file.startsWith('._')) return null;
  if (kept.some((segment) => JUNK_DIRS.has(segment))) return null;
  return kept.join('/');
}

function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  let count = 0;
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        if (file.name.endsWith('/')) return false;
        count += 1;
        total += file.originalSize;
        if (count > MAX_FILES || file.originalSize > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) {
          throw new DeckArchiveError('archive is too large to import');
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof DeckArchiveError) throw err;
    throw new DeckArchiveError('not a valid ZIP file');
  }
  const files = new Map<string, Uint8Array>();
  for (const [raw, data] of Object.entries(entries)) {
    const clean = cleanPath(raw);
    if (clean) files.set(clean, data);
  }
  return files;
}

// The deck root is the shallowest folder holding an `index.tsx`, so nested
// component folders with their own index files stay inside the deck.
function deckRoot(paths: string[]): string {
  const roots = paths
    .filter((p) => path.posix.basename(p) === 'index.tsx')
    .map((p) => path.posix.dirname(p).replace(/^\.$/, ''));
  if (roots.length === 0) throw new DeckArchiveError('no index.tsx found in the archive');
  const depth = (root: string) => (root ? root.split('/').length : 0);
  const shallowest = Math.min(...roots.map(depth));
  const candidates = roots.filter((root) => depth(root) === shallowest);
  if (candidates.length > 1) {
    throw new DeckArchiveError('the archive holds more than one deck; import them one at a time');
  }
  return candidates[0];
}

export function readDeckArchive(bytes: Uint8Array): DeckArchive {
  const all = unzip(bytes);
  const root = deckRoot([...all.keys()]);
  const prefix = root ? `${root}/` : '';
  const files = new Map<string, Uint8Array>();
  for (const [file, data] of all) {
    if (file.startsWith(prefix)) files.set(file.slice(prefix.length), data);
  }
  return { name: path.posix.basename(root), files };
}
