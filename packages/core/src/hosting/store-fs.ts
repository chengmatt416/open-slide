import type { ProjectDirent, ProjectFs, ProjectStats } from '../files/project-fs.ts';

export type StoredEntry = {
  /** Absolute POSIX path; a directory kept without files ends in `/`. */
  key: string;
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
};

/** Flat storage of files by path, which `storeFs` presents as a filesystem. */
export interface FileStore {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, data: Uint8Array): Promise<void>;
  delete(keys: string[]): Promise<void>;
  /** Every entry whose key starts with `prefix`. */
  list(prefix: string): Promise<StoredEntry[]>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function fsError(code: string, syscall: string, path: string): Error {
  return Object.assign(new Error(`${code}: ${syscall} '${path}'`), { code, syscall, path });
}

function clean(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return `/${parts.join('/')}`;
}

const dirKey = (path: string) => (path === '/' ? '/' : `${path}/`);

/** A `ProjectFs` over a flat `FileStore`, with Node's error codes. */
export function storeFs(store: FileStore): ProjectFs {
  const fileEntry = async (path: string) =>
    (await store.list(path)).find((e) => e.key === path) ?? null;
  const isDir = async (path: string) => path === '/' || (await store.list(dirKey(path))).length > 0;

  const children = async (path: string): Promise<Map<string, boolean>> => {
    const prefix = dirKey(path);
    const names = new Map<string, boolean>();
    for (const entry of await store.list(prefix)) {
      const rest = entry.key.slice(prefix.length);
      if (rest === '') continue;
      const slash = rest.indexOf('/');
      const name = slash === -1 ? rest : rest.slice(0, slash);
      names.set(name, names.get(name) === true || slash !== -1);
    }
    return names;
  };

  async function readFile(path: string): Promise<Uint8Array>;
  async function readFile(path: string, encoding: 'utf8'): Promise<string>;
  async function readFile(raw: string, encoding?: 'utf8'): Promise<Uint8Array | string> {
    const path = clean(raw);
    const data = await store.get(path);
    if (data === null) {
      throw fsError((await isDir(path)) ? 'EISDIR' : 'ENOENT', 'open', path);
    }
    return encoding ? decoder.decode(data) : data;
  }

  async function readdir(path: string): Promise<string[]>;
  async function readdir(path: string, options: { withFileTypes: true }): Promise<ProjectDirent[]>;
  async function readdir(
    raw: string,
    options?: { withFileTypes: true },
  ): Promise<string[] | ProjectDirent[]> {
    const path = clean(raw);
    if (!(await isDir(path))) {
      throw fsError((await fileEntry(path)) ? 'ENOTDIR' : 'ENOENT', 'scandir', path);
    }
    const names = [...(await children(path))].sort(([a], [b]) => (a < b ? -1 : 1));
    if (!options?.withFileTypes) return names.map(([name]) => name);
    return names.map(([name, dir]) => ({
      name,
      isFile: () => !dir,
      isDirectory: () => dir,
    }));
  }

  const fs: ProjectFs = {
    readFile,
    readdir,
    async writeFile(raw, data) {
      const path = clean(raw);
      if (await isDir(path)) throw fsError('EISDIR', 'open', path);
      await store.put(path, typeof data === 'string' ? encoder.encode(data) : data);
    },
    async mkdir(raw, options) {
      const path = clean(raw);
      if (await fileEntry(path)) throw fsError('EEXIST', 'mkdir', path);
      if (await isDir(path)) {
        if (options?.recursive) return undefined;
        throw fsError('EEXIST', 'mkdir', path);
      }
      await store.put(dirKey(path), new Uint8Array());
      return options?.recursive ? path : undefined;
    },
    async rm(raw, options) {
      const path = clean(raw);
      if (await fileEntry(path)) return store.delete([path]);
      if (await isDir(path)) {
        if (!options?.recursive) throw fsError('EISDIR', 'rm', path);
        return store.delete((await store.list(dirKey(path))).map((e) => e.key));
      }
      if (!options?.force) throw fsError('ENOENT', 'rm', path);
    },
    async unlink(raw) {
      const path = clean(raw);
      if (!(await fileEntry(path))) {
        throw fsError((await isDir(path)) ? 'EISDIR' : 'ENOENT', 'unlink', path);
      }
      await store.delete([path]);
    },
    async rename(rawFrom, rawTo) {
      const from = clean(rawFrom);
      const to = clean(rawTo);
      const data = await store.get(from);
      if (data !== null) {
        if (await isDir(to)) throw fsError('EISDIR', 'rename', to);
        await store.put(to, data);
        await store.delete([from]);
        return;
      }
      if (!(await isDir(from))) throw fsError('ENOENT', 'rename', from);
      if ((await children(to)).size > 0) throw fsError('ENOTEMPTY', 'rename', to);
      if (await fileEntry(to)) throw fsError('ENOTDIR', 'rename', to);
      const entries = await store.list(dirKey(from));
      for (const entry of entries) {
        const value = await store.get(entry.key);
        await store.put(
          dirKey(to) + entry.key.slice(dirKey(from).length),
          value ?? new Uint8Array(),
        );
      }
      await store.delete(entries.map((e) => e.key));
    },
    async cp(rawFrom, rawTo, options) {
      const from = clean(rawFrom);
      const to = clean(rawTo);
      const data = await store.get(from);
      const sources =
        data !== null
          ? [{ key: from, target: to }]
          : (await store.list(dirKey(from))).map((e) => ({
              key: e.key,
              target: dirKey(to) + e.key.slice(dirKey(from).length),
            }));
      if (sources.length === 0) throw fsError('ENOENT', 'cp', from);
      if (data === null && !options?.recursive) throw fsError('EISDIR', 'cp', from);
      const force = options?.force ?? true;
      if (options?.errorOnExist && !force) {
        for (const { target } of sources) {
          if (!target.endsWith('/') && (await fileEntry(target))) {
            throw fsError('EEXIST', 'cp', target);
          }
        }
      }
      for (const { key, target } of sources) {
        if (!force && !target.endsWith('/') && (await fileEntry(target))) continue;
        await store.put(target, (await store.get(key)) ?? new Uint8Array());
      }
    },
    async stat(raw): Promise<ProjectStats> {
      const path = clean(raw);
      const entry = await fileEntry(path);
      if (entry) {
        return {
          size: entry.size,
          mtimeMs: entry.mtimeMs,
          birthtimeMs: entry.birthtimeMs,
          isFile: () => true,
          isDirectory: () => false,
        };
      }
      if (!(await isDir(path))) throw fsError('ENOENT', 'stat', path);
      return { size: 0, mtimeMs: 0, birthtimeMs: 0, isFile: () => false, isDirectory: () => true };
    },
    async access(raw) {
      const path = clean(raw);
      if (!(await fileEntry(path)) && !(await isDir(path))) throw fsError('ENOENT', 'access', path);
    },
  };
  return fs;
}

/** A `FileStore` in memory, for tests and hosts that keep nothing. */
export function memoryFileStore(): FileStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  const times = new Map<string, { mtimeMs: number; birthtimeMs: number }>();
  return {
    files,
    async get(key) {
      return key.endsWith('/') ? null : (files.get(key) ?? null);
    },
    async put(key, data) {
      const now = Date.now();
      files.set(key, data);
      times.set(key, { mtimeMs: now, birthtimeMs: times.get(key)?.birthtimeMs ?? now });
    },
    async delete(keys) {
      for (const key of keys) {
        files.delete(key);
        times.delete(key);
      }
    },
    async list(prefix) {
      return [...files]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, data]) => ({
          key,
          size: data.length,
          ...(times.get(key) ?? { mtimeMs: 0, birthtimeMs: 0 }),
        }));
    },
  };
}
