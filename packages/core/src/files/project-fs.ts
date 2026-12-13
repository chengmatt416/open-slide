import nodeFs from 'node:fs/promises';

export type ProjectStats = {
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
  isFile(): boolean;
  isDirectory(): boolean;
};

export type ProjectDirent = { name: string; isFile(): boolean; isDirectory(): boolean };

/**
 * The part of `node:fs/promises` the dev API uses, so a host without a disk
 * can keep the project somewhere else. Errors carry Node's `code`, such as
 * `ENOENT` and `EEXIST`.
 */
export interface ProjectFs {
  readFile(path: string): Promise<Uint8Array>;
  readFile(path: string, encoding: 'utf8'): Promise<string>;
  writeFile(path: string, data: string | Uint8Array, encoding?: 'utf8'): Promise<void>;
  mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>;
  rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  cp(
    from: string,
    to: string,
    options?: { recursive?: boolean; errorOnExist?: boolean; force?: boolean },
  ): Promise<void>;
  readdir(path: string): Promise<string[]>;
  readdir(path: string, options: { withFileTypes: true }): Promise<ProjectDirent[]>;
  stat(path: string): Promise<ProjectStats>;
  access(path: string): Promise<void>;
  unlink(path: string): Promise<void>;
}

export const nodeProjectFs: ProjectFs = nodeFs;
