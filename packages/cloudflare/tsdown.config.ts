import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsdown';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8')) as { version: string };
const skillsRoot = resolve(here, '..', 'core', 'skills');

function readSkills(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(out, readSkills(abs));
    else if (entry.name.endsWith('.md'))
      out[relative(skillsRoot, abs).split('\\').join('/')] = readFileSync(abs, 'utf8');
  }
  return out;
}

export default defineConfig([
  {
    entry: { worker: 'src/worker/index.ts' },
    format: 'esm',
    fixedExtension: false,
    platform: 'neutral',
    target: 'es2022',
    clean: true,
    dts: false,
    external: [/^cloudflare:/, /^node:/],
    define: {
      __OPEN_SLIDE_SKILLS__: JSON.stringify(readSkills(skillsRoot)),
      __OPEN_SLIDE_CLOUDFLARE_VERSION__: JSON.stringify(pkg.version),
    },
  },
  {
    entry: { cli: 'src/cli/index.ts' },
    format: 'esm',
    fixedExtension: false,
    platform: 'node',
    target: 'node20',
    clean: false,
    dts: false,
  },
]);
