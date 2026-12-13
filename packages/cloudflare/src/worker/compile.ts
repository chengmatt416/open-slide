import { injectLocTags } from '@open-slide/core/hosting';
import { transform } from 'sucrase';
import type { FileInfo } from './files.ts';

export type HostedBundle = {
  entry: string;
  modules: Record<string, string>;
  styles: Record<string, string>;
  assets: Record<string, string>;
};

export type CompileErrorInfo = {
  message: string;
  file: string;
  loc?: { line: number; column: number };
  frame?: string;
};

export class CompileError extends Error {
  constructor(readonly info: CompileErrorInfo) {
    super(info.message);
  }
}

export interface SourceFiles {
  getText(path: string): string | null;
  info(path: string): FileInfo | null;
}

const CODE_RE = /\.(tsx|ts|jsx|js|mjs|cjs)$/;
const LOC_TAG_RE = /^slides\/[^/]+\/.+\.(tsx|jsx)$/;
const EXTENSIONS = ['', '.tsx', '.ts', '.jsx', '.js', '.json'];
const INDEXES = ['/index.tsx', '/index.ts', '/index.jsx', '/index.js'];
const REQUIRE_RE = /\brequire\((['"])([^'"\n]+)\1\)/g;
const CACHE_LIMIT = 500;

/** What the hosted app provides to decks; mirrors its module builtins. */
export const BUILTIN_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  '@open-slide/core',
  '@open-slide/core/locale',
]);

export type ImportProblem = { file: string; specifier: string; reason: 'missing' | 'package' };

type Compiled = { version: string; code: string; requires: string[] };

export function joinPath(from: string, specifier: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

/** Mirrors the app's resolution: relative paths and the `@assets/` alias. */
export function resolveSpecifier(from: string, specifier: string): string | null {
  if (specifier.startsWith('./') || specifier.startsWith('../')) return joinPath(from, specifier);
  if (specifier.startsWith('@assets/')) return `assets/${specifier.slice('@assets/'.length)}`;
  return null;
}

export function codeFrame(source: string, line: number, column: number): string {
  const lines = source.split('\n');
  const first = Math.max(1, line - 2);
  const last = Math.min(lines.length, line + 2);
  const width = String(last).length;
  const out: string[] = [];
  for (let n = first; n <= last; n++) {
    out.push(`${n === line ? '>' : ' '} ${String(n).padStart(width)} | ${lines[n - 1]}`);
    if (n === line) out.push(`  ${' '.repeat(width)} | ${' '.repeat(column)}^`);
  }
  return out.join('\n');
}

function transformOptions(path: string) {
  const ts = /\.tsx?$/.test(path);
  const jsx = !/\.ts$/.test(path);
  return {
    transforms: [
      ...(ts ? (['typescript'] as const) : []),
      ...(jsx ? (['jsx'] as const) : []),
      'imports' as const,
    ],
    jsxRuntime: 'automatic' as const,
    production: true,
    filePath: path,
  };
}

export class DeckCompiler {
  private readonly cache = new Map<string, Compiled>();

  constructor(
    private readonly files: SourceFiles,
    private readonly assetUrl: (file: FileInfo) => string,
  ) {}

  bundle(entry: string, problems?: ImportProblem[]): HostedBundle {
    const bundle: HostedBundle = { entry, modules: {}, styles: {}, assets: {} };
    const queue = [entry];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const path = queue.shift() as string;
      if (seen.has(path)) continue;
      seen.add(path);
      const info = this.files.info(path);
      if (!info) continue;
      if (path.endsWith('.css')) {
        bundle.styles[path] = this.files.getText(path) ?? '';
      } else if (path.endsWith('.json')) {
        bundle.modules[path] = this.files.getText(path) ?? 'null';
      } else if (!CODE_RE.test(path)) {
        bundle.assets[path] = this.assetUrl(info);
      } else {
        const compiled = this.compile(path, info);
        bundle.modules[path] = compiled.code;
        for (const specifier of compiled.requires) {
          const target = resolveSpecifier(path, specifier);
          if (target === null) {
            if (!BUILTIN_MODULES.has(specifier))
              problems?.push({ file: path, specifier, reason: 'package' });
            continue;
          }
          const found = this.find(target);
          if (found) queue.push(found);
          else problems?.push({ file: path, specifier, reason: 'missing' });
        }
      }
    }
    return bundle;
  }

  private find(path: string): string | null {
    for (const ext of EXTENSIONS) if (this.files.info(path + ext)) return path + ext;
    for (const index of INDEXES) if (this.files.info(path + index)) return path + index;
    return null;
  }

  private compile(path: string, info: FileInfo): Compiled {
    const version = `${info.mtime}:${info.size}`;
    const cached = this.cache.get(path);
    if (cached?.version === version) return cached;

    const source = this.files.getText(path) ?? '';
    const tagged = LOC_TAG_RE.test(path) ? (injectLocTags(source) ?? source) : source;
    let code: string;
    try {
      code = transform(tagged, transformOptions(path)).code;
    } catch (taggedError) {
      let err = taggedError;
      if (tagged !== source) {
        try {
          transform(source, transformOptions(path));
        } catch (sourceError) {
          err = sourceError;
        }
      }
      const e = err as Error & { loc?: { line: number; column: number } };
      const message = e.message
        .replace(/^Error transforming [^:]+: /, '')
        .replace(/ \(\d+:\d+\)$/, '');
      throw new CompileError({
        message,
        file: path,
        loc: e.loc,
        frame: e.loc ? codeFrame(source, e.loc.line, e.loc.column) : undefined,
      });
    }
    const requires = [...code.matchAll(REQUIRE_RE)].map((m) => m[2]);
    const compiled = { version, code, requires };
    this.cache.delete(path);
    this.cache.set(path, compiled);
    if (this.cache.size > CACHE_LIMIT) {
      this.cache.delete(this.cache.keys().next().value as string);
    }
    return compiled;
  }
}
