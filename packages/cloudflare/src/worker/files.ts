import type { FileStore, StoredEntry } from '@open-slide/core/hosting';
import { bytes, type Db, int, text } from './db.ts';

export const ROOT = '/project';

// Durable Object SQLite caps a value at 2 MB.
const CHUNK_BYTES = 1024 * 1024;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const HISTORY_RE = /\.(tsx|ts|jsx|js|json|md|mdx|css|svg|txt|html)$/i;
const HISTORY_MAX_BYTES = 512 * 1024;
const HISTORY_PER_FILE = 50;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  birthtime INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS file_chunks (
  path TEXT NOT NULL,
  seq INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (path, seq)
);
CREATE TABLE IF NOT EXISTS revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  data BLOB,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS revisions_by_path ON revisions (path, id);
`;

export type FileChange = { path: string; kind: 'create' | 'update' | 'delete' };

export type FileInfo = { path: string; size: number; mtime: number };

export type Revision = { id: number; path: string; at: number; actor: string; size: number | null };

export function relativePath(abs: string): string | null {
  if (abs === ROOT || abs === `${ROOT}/`) return '';
  return abs.startsWith(`${ROOT}/`) ? abs.slice(ROOT.length + 1) : null;
}

const upperBound = (prefix: string) => `${prefix}\u{10FFFF}`;

export class SqlFileStore {
  constructor(
    private readonly db: Db,
    private readonly onChange: (changes: FileChange[]) => void = () => {},
  ) {
    for (const statement of SCHEMA.split(';')) {
      if (statement.trim()) db.exec(statement);
    }
  }

  get(path: string): Uint8Array | null {
    const head = this.db.exec('SELECT size FROM files WHERE path = ?', path)[0];
    if (!head || path.endsWith('/')) return null;
    const chunks = this.db
      .exec('SELECT data FROM file_chunks WHERE path = ? ORDER BY seq', path)
      .map((row) => bytes(row.data));
    if (chunks.length === 1) return chunks[0];
    const out = new Uint8Array(int(head.size));
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  getText(path: string): string | null {
    const data = this.get(path);
    return data === null ? null : new TextDecoder().decode(data);
  }

  info(path: string): FileInfo | null {
    const row = this.db.exec('SELECT path, size, mtime FROM files WHERE path = ?', path)[0];
    return row ? { path: text(row.path), size: int(row.size), mtime: int(row.mtime) } : null;
  }

  /** Files (not directory markers) under `prefix`, sorted by path. */
  list(prefix = ''): FileInfo[] {
    return this.entries(prefix)
      .filter((e) => !e.key.endsWith('/'))
      .map((e) => ({ path: e.key, size: e.size, mtime: e.mtimeMs }));
  }

  isEmpty(): boolean {
    return this.db.exec('SELECT 1 FROM files LIMIT 1').length === 0;
  }

  put(path: string, data: Uint8Array, actor: string): void {
    if (data.length > MAX_FILE_BYTES) {
      throw Object.assign(new Error(`${path} is larger than 25 MB.`), { code: 'EFBIG' });
    }
    const now = Date.now();
    const birth = this.db.exec('SELECT birthtime FROM files WHERE path = ?', path)[0];
    this.db.transaction(() => {
      this.keepRevision(path, actor, now, data);
      this.db.exec('DELETE FROM file_chunks WHERE path = ?', path);
      for (let seq = 0, at = 0; at < data.length || seq === 0; seq++, at += CHUNK_BYTES) {
        this.db.exec(
          'INSERT INTO file_chunks (path, seq, data) VALUES (?, ?, ?)',
          path,
          seq,
          data.subarray(at, at + CHUNK_BYTES),
        );
      }
      this.db.exec(
        'INSERT OR REPLACE INTO files (path, size, mtime, birthtime) VALUES (?, ?, ?, ?)',
        path,
        data.length,
        now,
        birth ? int(birth.birthtime) : now,
      );
    });
    this.onChange([{ path, kind: birth ? 'update' : 'create' }]);
  }

  delete(paths: string[], actor: string): void {
    if (paths.length === 0) return;
    const now = Date.now();
    this.db.transaction(() => {
      for (const path of paths) {
        this.keepRevision(path, actor, now);
        this.db.exec('DELETE FROM file_chunks WHERE path = ?', path);
        this.db.exec('DELETE FROM files WHERE path = ?', path);
      }
    });
    this.onChange(paths.map((path) => ({ path, kind: 'delete' })));
  }

  revisions(path: string): Revision[] {
    return this.db
      .exec(
        'SELECT id, path, at, actor, length(data) AS size FROM revisions WHERE path = ? ORDER BY id DESC',
        path,
      )
      .map((row) => ({
        id: int(row.id),
        path: text(row.path),
        at: int(row.at),
        actor: text(row.actor),
        size: row.size == null ? null : int(row.size),
      }));
  }

  revision(id: number): { path: string; data: Uint8Array | null } | null {
    const row = this.db.exec('SELECT path, data FROM revisions WHERE id = ?', id)[0];
    if (!row) return null;
    return { path: text(row.path), data: row.data == null ? null : bytes(row.data) };
  }

  view(actor: string): FileStore {
    return {
      get: async (key) => {
        const path = relativePath(key);
        return path ? this.get(path) : null;
      },
      put: async (key, data) => {
        const path = relativePath(key);
        if (!path) throw Object.assign(new Error(`EACCES: ${key}`), { code: 'EACCES' });
        this.put(path, data, actor);
      },
      delete: async (keys) => {
        const paths = keys.map(relativePath).filter((p): p is string => !!p);
        this.delete(paths, actor);
      },
      list: async (prefix) => {
        const rel = relativePath(prefix) ?? (`${ROOT}/`.startsWith(prefix) ? '' : null);
        if (rel === null) return [];
        return this.entries(rel).map((e) => ({ ...e, key: `${ROOT}/${e.key}` }));
      },
    };
  }

  private entries(prefix: string): StoredEntry[] {
    return this.db
      .exec(
        'SELECT path, size, mtime, birthtime FROM files WHERE path >= ? AND path < ? ORDER BY path',
        prefix,
        upperBound(prefix),
      )
      .map((row) => ({
        key: text(row.path),
        size: int(row.size),
        mtimeMs: int(row.mtime),
        birthtimeMs: int(row.birthtime),
      }));
  }

  private keepRevision(path: string, actor: string, at: number, next?: Uint8Array): void {
    if (!HISTORY_RE.test(path)) return;
    const previous = this.db.exec('SELECT size FROM files WHERE path = ?', path)[0];
    if (previous && int(previous.size) > HISTORY_MAX_BYTES) return;
    const data = previous ? this.get(path) : null;
    if (data && next && sameBytes(data, next)) return;
    this.db.exec(
      'INSERT INTO revisions (path, data, at, actor) VALUES (?, ?, ?, ?)',
      path,
      data,
      at,
      actor,
    );
    this.db.exec(
      `DELETE FROM revisions WHERE path = ? AND id NOT IN (
         SELECT id FROM revisions WHERE path = ? ORDER BY id DESC LIMIT ?
       )`,
      path,
      path,
      HISTORY_PER_FILE,
    );
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
