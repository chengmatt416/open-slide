import path from 'node:path';
import type { Plugin } from 'vite';
import { injectLocTags } from '../editing/loc-tags.ts';
import { moduleOffset } from '../editing/module-edits.ts';
export { injectLocTags };

export type LocTagsPluginOptions = {
  userCwd: string;
  slidesDir?: string;
};

// Vite normally hands `id` to plugins with forward slashes, but other
// plugins or virtual modules can pass through Windows-style paths.
// Compare both sides in POSIX shape so the match doesn't depend on
// which separator the caller happened to use.
function isSlideSourceFile(id: string, slidesRootPosix: string): boolean {
  const filePath = id.split(/[?#]/)[0].replace(/\\/g, '/');
  if (!filePath.startsWith(`${slidesRootPosix}/`)) return false;
  if (!/\.[jt]sx$/.test(filePath)) return false;
  if (filePath.endsWith('.d.ts') || filePath.endsWith('.test.tsx')) return false;
  const rel = filePath.slice(slidesRootPosix.length + 1);
  return rel.includes('/');
}

export function locTagsPlugin(opts: LocTagsPluginOptions): Plugin {
  const slidesRoot = path.resolve(opts.userCwd, opts.slidesDir ?? 'slides').replace(/\\/g, '/');
  return {
    name: 'open-slide:loc-tags',
    // Must run before @vitejs/plugin-react so the JSX transform
    // sees our injected attributes.
    enforce: 'pre',
    transform(code, id) {
      if (!isSlideSourceFile(id, slidesRoot)) return null;
      const rel = id.split(/[?#]/)[0].replace(/\\/g, '/').slice(slidesRoot.length + 1);
      const next = injectLocTags(code, moduleOffset(rel.slice(rel.indexOf('/') + 1)));
      if (next === null) return null;
      return { code: next, map: null };
    },
  };
}
