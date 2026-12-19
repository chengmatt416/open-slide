import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:open-slide/slides', () => ({
  slideIds: [],
  slideThemes: {},
  slideCreatedAt: {},
  loadSlide: async () => {
    throw new Error('not found');
  },
}));
vi.mock('virtual:open-slide/config', () => ({
  default: {
    locale: 'en',
    build: { showSlideBrowser: true, showSlideUi: true, allowHtmlDownload: true },
  },
}));

import { evaluateCompiledSlide } from './compiled-slide';
import type { SlideDeck } from './sdk';
import { parsePresentationZip } from './zip-import';

const repoRoot = path.resolve(fileURLToPath(new URL('../../../../..', import.meta.url)));

describe('zip-import', () => {
  it('parses a single slide folder ZIP with helper modules, CSS, and local assets', async () => {
    const zip = zipSync({
      '__MACOSX/my-deck/._index.tsx': strToU8('junk'),
      'my-deck/.DS_Store': strToU8('junk'),
      'my-deck/badge.tsx': strToU8(`
        export function Badge({ label }: { label: string }) {
          return <span>{label}</span>;
        }
      `),
      'my-deck/styles.css': strToU8('.hero { color: red; }'),
      'my-deck/assets/logo.png': new Uint8Array([137, 80, 78, 71]),
      'my-deck/index.tsx': strToU8(`
        import type { DesignSystem, Page, SlideMeta } from '@open-slide/core';
        import logo from './assets/logo.png';
        import { Badge } from './badge';
        import './styles.css';

        export const meta: SlideMeta = { title: 'My Custom Talk' };
        export const design: DesignSystem = {
          palette: { bg: '#ffffff', text: '#111111', accent: '#ff0000' },
          fonts: { display: 'sans-serif', body: 'sans-serif' },
          typeScale: { hero: 120, body: 24 },
          radius: 8,
        };
        export const notes = ['Private note'];

        const Slide1: Page = () => (
          <div>
            <Badge label="Live" />
            <img src={logo} alt="logo" />
          </div>
        );

        export default [Slide1] satisfies Page[];
      `),
    });

    const result = await parsePresentationZip(zip, 'my-deck.zip');
    expect(result.decks).toHaveLength(1);
    const [deck] = result.decks;
    expect(deck.error).toBeUndefined();
    expect(deck.suggestedId).toBe('my-deck');
    expect(deck.title).toBe('My Custom Talk');
    expect(deck.pageCount).toBe(1);
    expect(deck.notes).toEqual(['Private note']);
    expect(deck.assets).toHaveLength(1);
    expect(deck.assets[0].relPath).toBe('logo.png');
    expect(deck.assets[0].mime).toBe('image/png');
    expect(deck.bundle.css).toEqual(['.hero { color: red; }']);

    expect(deck.design).toBeDefined();
    if (!deck.design) return;

    const runtimeDeck: SlideDeck = {
      id: 'my-deck',
      meta: { id: 'my-deck', title: deck.title },
      design: deck.design,
      renderMode: 'compiled',
      pages: [],
      pageCount: deck.pageCount,
      bundle: deck.bundle,
      notes: deck.notes,
    };

    const evaluatedPublic = evaluateCompiledSlide(runtimeDeck, {
      stripNotes: true,
      skipCssInjection: true,
    });
    expect(evaluatedPublic.default).toHaveLength(1);
    expect(evaluatedPublic.notes).toBeUndefined();
    expect(evaluatedPublic.meta?.title).toBe('My Custom Talk');
  });

  const filmDeck = path.join(repoRoot, 'apps/demo/slides/film-2min/index.tsx');

  it.skipIf(!fs.existsSync(filmDeck))(
    'parses a real multi-deck open-slide project ZIP with shared @assets/figma images',
    async () => {
      const filmSrc = fs.readFileSync(filmDeck, 'utf8');
      const ipadPng = fs.readFileSync(path.join(repoRoot, 'apps/demo/assets/figma/ipad-home.png'));
      const iphonePng = fs.readFileSync(
        path.join(repoRoot, 'apps/demo/assets/figma/iphone-today.png'),
      );

      const zip = zipSync({
        'pitch-deck/slides/film-2min/index.tsx': strToU8(filmSrc),
        'pitch-deck/assets/figma/ipad-home.png': new Uint8Array(ipadPng),
        'pitch-deck/assets/figma/iphone-today.png': new Uint8Array(iphonePng),
      });

      const result = await parsePresentationZip(zip, 'pitch-deck.zip');
      expect(result.decks).toHaveLength(1);
      const [deck] = result.decks;
      expect(deck.error).toBeUndefined();
      expect(deck.suggestedId).toBe('film-2min');
      expect(deck.title).toMatch(/Film scenes/);
      expect(deck.pageCount).toBe(12);
      expect(deck.assets.map((a) => a.relPath).sort()).toEqual([
        'figma/ipad-home.png',
        'figma/iphone-today.png',
      ]);
    },
  );

  it('reports a helpful error when an @assets import is missing from the ZIP', async () => {
    const zip = zipSync({
      'film-2min/index.tsx': strToU8(`
        import hero from '@assets/figma/ipad-home.png';
        export default [() => <img src={hero} />];
      `),
    });

    const result = await parsePresentationZip(zip, 'film-2min.zip');
    expect(result.decks).toHaveLength(1);
    expect(result.decks[0].error).toContain('Missing asset(s) in ZIP');
    expect(result.decks[0].error).toContain('@assets/figma/ipad-home.png');
  });
});
