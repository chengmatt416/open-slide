import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';
import { GPU_SHADERS } from './gpu-shaders.ts';

const GPU_VMOD = 'virtual:open-slide/gpu';
const RESOLVED = `\0${GPU_VMOD}`;
const OFF = 'export const gpuRuntime = null;\n';

type Vgpu = { version: string; prepareEntry: string };

// The app imports vgpu by name from core's own location, so look for it the
// way Vite will: up the node_modules folders, without NODE_PATH.
export function findVgpu(coreRoot: string): Vgpu | null {
  for (let dir = coreRoot; ; dir = path.dirname(dir)) {
    const pkgPath = path.join(dir, 'node_modules', 'vgpu', 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const real = realpathSync(pkgPath);
        const { version } = JSON.parse(readFileSync(real, 'utf8')) as { version: string };
        return { version, prepareEntry: createRequire(real).resolve('@vgpu/wgsl/prepare') };
      } catch {
        return null;
      }
    }
    if (path.dirname(dir) === dir) return null;
  }
}

type PrepareShader = (wgsl: string) => unknown;

export async function gpuModule(vgpu: Vgpu | null): Promise<string> {
  if (!vgpu) return OFF;
  const { prepareShader } = (await import(pathToFileURL(vgpu.prepareEntry).href)) as {
    prepareShader: PrepareShader;
  };
  const shaders = Object.fromEntries(
    Object.entries(GPU_SHADERS).map(([name, wgsl]) => [name, prepareShader(wgsl)]),
  );
  return `export const gpuRuntime = {\n  load: () => import('vgpu'),\n  shaders: ${JSON.stringify(shaders)},\n};\n`;
}

/**
 * Serves `virtual:open-slide/gpu`: the shader effects' prepared WGSL and a
 * loader for vgpu when the project installs it, or `null` so the animations
 * fall back to CSS.
 */
export function gpuPlugin({ coreRoot }: { coreRoot: string }): Plugin {
  const vgpu = findVgpu(coreRoot);
  return {
    name: 'open-slide:gpu',
    config: () => (vgpu ? { optimizeDeps: { include: ['vgpu'] } } : undefined),
    resolveId: (id) => (id === GPU_VMOD ? RESOLVED : null),
    async load(id) {
      if (id !== RESOLVED) return null;
      try {
        return await gpuModule(vgpu);
      } catch (err) {
        this.warn(
          `GPU animations are off: could not prepare their shaders with vgpu ${vgpu?.version} (${(err as Error).message}). They play with CSS instead.`,
        );
        return OFF;
      }
    },
  };
}
