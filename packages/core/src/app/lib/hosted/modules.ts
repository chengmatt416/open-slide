/**
 * A deck compiled by a hosted backend: CommonJS modules keyed by their
 * workspace path (`slides/intro/index.tsx`), stylesheets, and the URLs of the
 * assets they import.
 */
export type HostedBundle = {
  entry: string;
  modules: Record<string, string>;
  styles?: Record<string, string>;
  assets?: Record<string, string>;
};

export type Builtins = Record<string, unknown>;

const EXTENSIONS = ['', '.tsx', '.ts', '.jsx', '.js', '.json'];
const INDEXES = ['/index.tsx', '/index.ts', '/index.jsx', '/index.js'];

export function joinPath(from: string, specifier: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

/** The workspace path a specifier names, or null for a package import. */
export function resolveSpecifier(from: string, specifier: string): string | null {
  if (specifier.startsWith('./') || specifier.startsWith('../')) return joinPath(from, specifier);
  if (specifier.startsWith('@assets/')) return `assets/${specifier.slice('@assets/'.length)}`;
  return null;
}

function findModule(bundle: HostedBundle, path: string): string | null {
  for (const ext of EXTENSIONS) if (Object.hasOwn(bundle.modules, path + ext)) return path + ext;
  for (const index of INDEXES) if (Object.hasOwn(bundle.modules, path + index)) return path + index;
  return null;
}

function injectStyle(path: string, css: string) {
  const id = `osd-hosted:${path}`;
  let el = document.querySelector<HTMLStyleElement>(`style[data-osd-hosted="${CSS.escape(id)}"]`);
  if (!el) {
    el = document.createElement('style');
    el.dataset.osdHosted = id;
    document.head.appendChild(el);
  }
  if (el.textContent !== css) el.textContent = css;
}

/** Runs a hosted bundle and returns its entry module's exports. */
export function evaluateBundle(bundle: HostedBundle, builtins: Builtins): Record<string, unknown> {
  const cache = new Map<string, { exports: Record<string, unknown> }>();

  const load = (path: string): Record<string, unknown> => {
    const cached = cache.get(path);
    if (cached) return cached.exports;
    const code = bundle.modules[path];
    if (path.endsWith('.json')) {
      const value = JSON.parse(code) as Record<string, unknown>;
      const exports = { ...value, default: value, __esModule: true };
      cache.set(path, { exports });
      return exports;
    }
    const module = { exports: {} as Record<string, unknown> };
    cache.set(path, module);
    const require = (specifier: string): unknown => {
      if (Object.hasOwn(builtins, specifier)) return builtins[specifier];
      const target = resolveSpecifier(path, specifier);
      if (target === null) {
        throw new Error(`"${specifier}" is not available to hosted decks (imported by ${path}).`);
      }
      const css = bundle.styles?.[target];
      if (css !== undefined) {
        injectStyle(target, css);
        return {};
      }
      const asset = bundle.assets?.[target];
      if (asset !== undefined) return { default: asset, __esModule: true };
      const found = findModule(bundle, target);
      if (found === null) throw new Error(`Cannot find "${specifier}" (imported by ${path}).`);
      return load(found);
    };
    const run = new Function('require', 'module', 'exports', `${code}\n//# sourceURL=${path}`);
    run(require, module, module.exports);
    return module.exports;
  };

  return load(bundle.entry);
}
