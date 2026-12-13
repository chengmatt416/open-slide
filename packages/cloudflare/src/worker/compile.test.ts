import { describe, expect, it } from 'vitest';
import { CompileError, DeckCompiler, type ImportProblem } from './compile.ts';
import { SqlFileStore } from './files.ts';
import { fileUrl } from './hosted.ts';
import { memoryDb } from './test-utils.ts';

function deck(files: Record<string, string>) {
  const store = new SqlFileStore(memoryDb());
  for (const [path, text] of Object.entries(files))
    store.put(path, new TextEncoder().encode(text), 'test');
  return { store, compiler: new DeckCompiler(store, fileUrl) };
}

describe('DeckCompiler', () => {
  it('bundles a deck with its components, styles, data and assets', () => {
    const { compiler } = deck({
      'slides/intro/index.tsx': `import type { Page } from '@open-slide/core';
import { Card } from './card';
import logo from './assets/logo.png';
import data from './data.json';
import './theme.css';
const One: Page = () => <Card title={data.title}><img src={logo} /></Card>;
export default [One] satisfies Page[];`,
      'slides/intro/card.tsx': `export const Card = ({ title, children }: { title: string; children: unknown }) => <section><h1>{title}</h1>{children}</section>;`,
      'slides/intro/data.json': '{"title":"Hello"}',
      'slides/intro/theme.css': 'h1 { color: red }',
      'slides/intro/assets/logo.png': 'png',
    });
    const problems: ImportProblem[] = [];
    const bundle = compiler.bundle('slides/intro/index.tsx', problems);
    expect(problems).toEqual([]);
    expect(Object.keys(bundle.modules).sort()).toEqual([
      'slides/intro/card.tsx',
      'slides/intro/data.json',
      'slides/intro/index.tsx',
    ]);
    expect(bundle.modules['slides/intro/index.tsx']).toContain('require("react/jsx-runtime")');
    expect(bundle.modules['slides/intro/index.tsx']).toMatch(/data-slide-loc/);
    expect(bundle.styles['slides/intro/theme.css']).toBe('h1 { color: red }');
    expect(bundle.assets['slides/intro/assets/logo.png']).toMatch(
      /^\/__hosted\/files\/slides\/intro\/assets\/logo\.png\?v=/,
    );
  });

  it('reports syntax errors against the source the user wrote', () => {
    const { compiler } = deck({
      'slides/broken/index.tsx':
        'const One = () => <div />;\nconst two = ;\nexport default [One];\n',
    });
    let error: CompileError | null = null;
    try {
      compiler.bundle('slides/broken/index.tsx');
    } catch (err) {
      error = err as CompileError;
    }
    expect(error).toBeInstanceOf(CompileError);
    expect(error?.info).toMatchObject({ file: 'slides/broken/index.tsx', loc: { line: 2 } });
    expect(error?.info.message).not.toMatch(/Error transforming/);
    expect(error?.info.frame).toContain('> 2 | const two = ;');
  });

  it('lists imports a hosted deck cannot load', () => {
    const { compiler } = deck({
      'slides/x/index.tsx': `import { motion } from 'framer-motion';\nimport { Gone } from './gone';\nimport { useState } from 'react';\nexport default [() => <motion.div><Gone />{String(useState)}</motion.div>];`,
    });
    const problems: ImportProblem[] = [];
    compiler.bundle('slides/x/index.tsx', problems);
    expect(problems).toEqual([
      { file: 'slides/x/index.tsx', specifier: 'framer-motion', reason: 'package' },
      { file: 'slides/x/index.tsx', specifier: './gone', reason: 'missing' },
    ]);
  });
});
