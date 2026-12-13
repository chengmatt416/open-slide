import { describe, expect, it } from 'vitest';
import { evaluateBundle, joinPath, resolveSpecifier } from './modules';

describe('resolveSpecifier', () => {
  it('resolves relative and @assets imports to workspace paths', () => {
    expect(resolveSpecifier('slides/intro/index.tsx', './parts/card')).toBe(
      'slides/intro/parts/card',
    );
    expect(resolveSpecifier('slides/intro/index.tsx', '../../themes/ink.demo')).toBe(
      'themes/ink.demo',
    );
    expect(resolveSpecifier('slides/intro/index.tsx', '@assets/logo.svg')).toBe('assets/logo.svg');
    expect(resolveSpecifier('slides/intro/index.tsx', 'react')).toBeNull();
    expect(joinPath('a/b/c.ts', '../../d')).toBe('d');
  });
});

describe('evaluateBundle', () => {
  const builtins = { react: { version: 'test' } };

  it('runs CommonJS modules with builtins, relative modules, JSON and assets', () => {
    const exports = evaluateBundle(
      {
        entry: 'slides/intro/index.tsx',
        modules: {
          'slides/intro/index.tsx': [
            'const react = require("react");',
            'const card = require("./card");',
            'const data = require("./data.json");',
            'const logo = require("./assets/logo.png");',
            'exports.default = [react.version, card.title, data.default.n, logo.default];',
          ].join('\n'),
          'slides/intro/card.tsx': 'exports.title = "Card";',
          'slides/intro/data.json': '{"n": 3}',
        },
        assets: { 'slides/intro/assets/logo.png': '/__assets/intro/logo.png' },
      },
      builtins,
    );
    expect(exports.default).toEqual(['test', 'Card', 3, '/__assets/intro/logo.png']);
  });

  it('shares one instance between importers and allows cycles', () => {
    const exports = evaluateBundle(
      {
        entry: 'a.ts',
        modules: {
          'a.ts': 'exports.name = "a"; const b = require("./b"); exports.seen = b.seen;',
          'b.ts': 'const a = require("./a"); exports.seen = a.name;',
        },
      },
      builtins,
    );
    expect(exports.seen).toBe('a');
  });

  it('names the importer when a package or file is missing', () => {
    const run = (code: string) =>
      evaluateBundle({ entry: 'slides/x/index.tsx', modules: { 'slides/x/index.tsx': code } }, {});
    expect(() => run('require("lodash")')).toThrow(
      '"lodash" is not available to hosted decks (imported by slides/x/index.tsx).',
    );
    expect(() => run('require("./nope")')).toThrow(
      'Cannot find "./nope" (imported by slides/x/index.tsx).',
    );
  });
});
