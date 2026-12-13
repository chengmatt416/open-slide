import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findVgpu, gpuModule } from './gpu-plugin';
import { GPU_SHADERS } from './gpu-shaders';

describe('gpu plugin', () => {
  it('turns shader effects off when vgpu is not installed', async () => {
    expect(await gpuModule(null)).toBe('export const gpuRuntime = null;\n');
  });

  it('finds vgpu above core and its shader preparer beside it', () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'open-slide-gpu-')));
    const write = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    };
    write('node_modules/vgpu/package.json', '{"name":"vgpu","version":"9.9.9"}');
    write(
      'node_modules/@vgpu/wgsl/package.json',
      '{"name":"@vgpu/wgsl","exports":{"./prepare":"./prepare.js"}}',
    );
    write('node_modules/@vgpu/wgsl/prepare.js', '');
    const core = path.join(dir, 'node_modules', '@open-slide', 'core');
    mkdirSync(core, { recursive: true });
    expect(findVgpu(core)).toEqual({
      version: '9.9.9',
      prepareEntry: path.join(dir, 'node_modules/@vgpu/wgsl/prepare.js'),
    });
    expect(findVgpu(path.join(dir, 'elsewhere'))).toEqual(findVgpu(core));
  });

  it('prepares every shader with the installed vgpu', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'open-slide-gpu-'));
    const prepareEntry = path.join(dir, 'prepare.mjs');
    writeFileSync(
      prepareEntry,
      'export const prepareShader = (wgsl) => ({ version: 2, lines: wgsl.split("\\n").length });',
    );
    const code = await gpuModule({ version: '0.6.0', prepareEntry });
    expect(code).toContain("load: () => import('vgpu')");
    const shaders = JSON.parse(
      code.slice(code.indexOf('shaders: ') + 9, code.lastIndexOf(',\n};')),
    );
    expect(Object.keys(shaders)).toEqual(Object.keys(GPU_SHADERS));
    expect(shaders.burn).toMatchObject({ version: 2 });
  });
});
