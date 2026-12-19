import { describe, expect, it } from 'vitest';
import type { SlidePage } from '../sdk';
import { applyOutline, composeDeck, composePages, outlineOf } from './compose';
import { autoLayout, pageToMarkdown, toContent } from './layout';
import { parseSlide, parseStat, parseStep, splitOutline } from './markdown';

const layoutOf = (md: string, index = 1) => autoLayout(parseSlide(md), index);

describe('parseSlide', () => {
  it('reads titles, hints, tags, lead lines, items and notes', () => {
    const slide = parseSlide(
      '# Why now {statement}\nTag: Context\nThe market moved.\n- one\n- two\nNotes: Say it slowly.\nSecond line.',
    );
    expect(slide).toMatchObject({
      title: 'Why now',
      hint: 'statement',
      tag: 'Context',
      lead: ['The market moved.'],
      items: ['one', 'two'],
      notes: 'Say it slowly.\nSecond line.',
    });
  });

  it('reads quotes with attribution, groups and code', () => {
    const quote = parseSlide('# Voices\n> It changed everything.\n— Ada, CTO at Lumen');
    expect(quote.quote).toEqual({
      text: 'It changed everything.',
      author: 'Ada',
      role: 'CTO at Lumen',
    });
    const groups = parseSlide('# Compare\n## Before\n- slow\n## After\n- fast');
    expect(groups.groups.map((g) => g.title)).toEqual(['Before', 'After']);
    const code = parseSlide('# API\n```ts\nconst a = 1;\n```');
    expect(code.code).toEqual({ lang: 'ts', text: 'const a = 1;' });
  });

  it('accepts localized note keys and literal escapes', () => {
    expect(parseSlide('# A\n備註：慢慢說').notes).toBe('慢慢說');
    expect(parseSlide('# A\n\\2026 — the year').lead).toEqual(['2026 — the year']);
  });
});

describe('stats and steps', () => {
  it('recognizes numbers that lead a line', () => {
    expect(parseStat('$4.2B — Serviceable market')).toEqual({
      value: '$4.2B',
      label: 'Serviceable market',
    });
    expect(parseStat('47 min — Duration')).toEqual({ value: '47 min', label: 'Duration' });
    expect(parseStat('120% Net retention')).toEqual({ value: '120%', label: 'Net retention' });
    expect(parseStat('3 reasons we win')).toBeNull();
    expect(parseStat('2026 Annual review')).toBeNull();
  });

  it('recognizes dated and numbered steps', () => {
    expect(parseStep('Q1: Foundations — Speed and stability')).toEqual({
      step: 'Q1',
      title: 'Foundations',
      desc: 'Speed and stability',
    });
    expect(parseStep('09:30 — Exercise one')).toMatchObject({
      step: '09:30',
      title: 'Exercise one',
    });
    expect(parseStep('第一週：認識題型')).toMatchObject({ step: '第一週', title: '認識題型' });
    expect(parseStep('Ship the thing')).toBeNull();
  });
});

describe('autoLayout', () => {
  it('picks a layout from the shape of the content', () => {
    expect(layoutOf('# Hello\nSubtitle', 0)).toBe('cover');
    expect(layoutOf('# A bold claim\nWhy it matters')).toBe('statement');
    expect(layoutOf('# Points\n- a\n- b long point here')).toBe('headline-bullets');
    expect(layoutOf('# Market\n$4B — TAM\nHow we sized it')).toBe('big-stat');
    expect(layoutOf('# Traction\n38 — customers\n4× — growth')).toBe('cards-grid');
    expect(layoutOf('# Features\n- Fast: really\n- Smart: very\n- Safe: always')).toBe(
      'cards-grid',
    );
    expect(layoutOf('# Plan\n- Q1: Build\n- Q2: Launch')).toBe('timeline');
    expect(layoutOf('# Compare\n## Before\n- slow\n## After\n- fast')).toBe('split-columns');
    expect(layoutOf('# Pillars\n## One\n## Two\n## Three')).toBe('cards-grid');
    expect(layoutOf('# Q\n> words\n— Ada')).toBe('quote');
    expect(layoutOf('# Code\n```\nx\n```')).toBe('code');
    expect(layoutOf('# Forced {section}\n- a\n- b')).toBe('section');
  });
});

describe('toContent', () => {
  it('moves what the layout cannot show into the notes', () => {
    const slide = parseSlide('# Market\n$4B — TAM\n$1B — SAM\nContext');
    const content = toContent(slide, 'big-stat');
    expect(content).toMatchObject({ stat: '$4B', statLabel: 'TAM', statContext: 'Context' });
    expect(content.notes).toContain('$1B — SAM');
  });

  it('caps long lists', () => {
    const items = Array.from({ length: 12 }, (_, i) => `- point ${i + 1}`).join('\n');
    const content = toContent(parseSlide(`# Many\n${items}`), 'headline-bullets');
    expect(content.points).toHaveLength(10);
    expect(content.notes).toBe('- point 11\n- point 12');
  });
});

const ROUND_TRIP = [
  '# Hello world\nA subtitle\nJane Doe',
  '# Why now\nThe shift that makes this possible.',
  '# Problems\nTag: Problem\n- Slow\n- Costly\n- Fragile',
  '# Market\n$4.2B — Serviceable market\nHow we sized it.',
  '# Compare\n## Before\n- Slow\n## After\n- Fast',
  '# Features\n- Fast: really fast\n- Smart: learns',
  '# Plan\n- Q1: Build — the core\n- Q2: Launch',
  '# Voices\n> It changed everything.\n— Ada, CTO',
  '# API\n```ts\nconst a = 1;\n```',
  '# Forced section {section}\nPart two',
  '# Just bullets {bullets}\n- Fast: really\n- Smart: learns',
  '# With notes\n- a\n- b\nNotes: Remember this.\nAnd this.',
];

describe('pageToMarkdown', () => {
  it.each(ROUND_TRIP)('round-trips %j', (md) => {
    const index = md.startsWith('# Hello') ? 0 : 3;
    const slide = parseSlide(md);
    const page = toContent(slide, autoLayout(slide, index)) as SlidePage;
    const out = pageToMarkdown(page, index) as string;
    const again = parseSlide(out);
    expect(toContent(again, autoLayout(again, index))).toEqual(page);
  });

  it('escapes plain text that would read as syntax', () => {
    const page: SlidePage = {
      layout: 'statement',
      title: 'Year',
      subtitle: '2026 — the year we ship',
    };
    const out = pageToMarkdown(page, 2) as string;
    expect(out).toContain('\\2026');
    const again = parseSlide(out);
    expect(toContent(again, autoLayout(again, 2))).toMatchObject({
      layout: 'statement',
      subtitle: page.subtitle,
    });
  });

  it('skips layouts it cannot express', () => {
    expect(pageToMarkdown({ layout: 'radar', title: 'x' }, 1)).toBeNull();
  });
});

const motion = { style: 'editorial', pacing: 'balanced', reveal: 'auto' } as const;

describe('composeDeck', () => {
  it('builds a themed deck with motion and stable ids', () => {
    const deck = composeDeck(
      { useCase: 'pitch', theme: 'paper', motion, length: 'short', locale: 'en' },
      [{ markdown: '# Deck\nSub' }, { markdown: '# Points\n- one\n- two', sample: true }],
    );
    expect(deck.design.palette.bg).toBe('#f5f1e8');
    expect(deck.transition).toBe('rise');
    expect(deck.pages).toHaveLength(2);
    expect(deck.pages[0].layout).toBe('cover');
    expect(deck.pages[1]).toMatchObject({ layout: 'headline-bullets', sample: true });
    expect(deck.pages[1].animations?.['10']).toBeTruthy();
    expect(deck.pages.every((p) => p.id?.startsWith('p-'))).toBe(true);
  });

  it('varies long runs of bullet slides', () => {
    const list = '- Alpha\n- Beta\n- Gamma';
    const pages = composePages(
      ['# A\nsub', `# B\n${list}`, `# C\n${list}`, `# D\n${list}`].map((markdown) => ({
        markdown,
      })),
      motion,
    );
    expect(pages.map((p) => p.layout)).toEqual([
      'cover',
      'headline-bullets',
      'headline-bullets',
      'cards-grid',
    ]);
    expect(outlineOf({ pages })[3].markdown).toContain('{cards}');
  });

  it('plans click reveals that keep a card together', () => {
    const [, page] = composePages(
      [
        { markdown: '# A' },
        { markdown: '# B\n- One: first\n- Two: second\n- Three: third' },
        { markdown: '# C' },
      ],
      { ...motion, reveal: 'click' },
    );
    expect(page.animations?.['40']).not.toContain('trigger=with');
    expect(page.animations?.['50']).toContain('trigger=with');
  });
});

describe('applyOutline', () => {
  const deck = composeDeck(
    { useCase: 'pitch', theme: 'midnight', motion, length: 'short', locale: 'en' },
    [
      { markdown: '# Deck' },
      { markdown: '# Points\n- one\n- two', sample: true },
      { markdown: '# End\nBye' },
    ],
  );
  const [cover, points, end] = deck.pages;

  it('keeps pages by key, rebuilds edited ones and keeps their design', () => {
    const styled = { ...deck, pages: [cover, { ...points, customStyles: { color: 'red' } }, end] };
    const next = applyOutline(styled, [
      { key: end.id },
      { key: points.id, markdown: '# Points\n- one\n- two\n- three' },
      { markdown: '# New one\n- x\n- y' },
    ]);
    expect(next.map((p) => p.title)).toEqual(['End', 'Points', 'New one']);
    expect(next[1]).toMatchObject({
      id: points.id,
      points: ['one', 'two', 'three'],
      customStyles: { color: 'red' },
    });
    expect(next[1].sample).toBeUndefined();
    expect(next[1].animations?.['12']).toBeTruthy();
    expect(next[2].id).toMatch(/^p-/);
  });

  it('leaves hand-made animations alone', () => {
    const custom = { ...points, animations: { '1': 'zoom-in' } };
    const next = applyOutline({ ...deck, pages: [cover, custom, end] }, [
      { key: cover.id },
      { key: points.id, markdown: '# Points\n- one' },
    ]);
    expect(next[1].animations).toEqual({ '1': 'zoom-in' });
  });

  it('keys pages without ids by position', () => {
    const legacy = { pages: [{ layout: 'cover', title: 'Old' } as SlidePage], notes: ['note'] };
    const outline = outlineOf(legacy);
    expect(outline[0]).toMatchObject({ key: '#0', markdown: '# Old\nNotes: note' });
    const next = applyOutline(legacy, [{ key: '#0' }]);
    expect(next[0]).toMatchObject({ title: 'Old', notes: 'note' });
    expect(next[0].id).toMatch(/^p-/);
  });
});

describe('splitOutline', () => {
  it('splits on headings and rules but not inside code', () => {
    expect(splitOutline('# A\n- x\n---\nloose\n# B\n```\n# not a slide\n```')).toEqual([
      '# A\n- x',
      'loose',
      '# B\n```\n# not a slide\n```',
    ]);
  });
});

describe('storylines', async () => {
  const { STORYLINES, copyBook, storylineOutline } = await import('./storylines');
  const locales = ['en', 'zh-TW', 'zh-CN', 'ja', 'es'];
  const layouts = (locale: string, id: string) =>
    composePages(
      storylineOutline(id, locale, 'long', { title: 'T' }).map((markdown) => ({ markdown })),
      motion,
    ).map((p) => p.layout);

  it.each(STORYLINES.map((s) => s.id))(
    '%s has one tier per slide and the same layouts in every language',
    (id) => {
      const line = STORYLINES.find((s) => s.id === id);
      const english = layouts('en', id);
      expect(english).toHaveLength((line?.tiers.length ?? 0) + 1);
      for (const locale of locales.slice(1))
        expect([locale, layouts(locale, id)]).toEqual([locale, english]);
      for (const locale of locales) expect(copyBook(locale).storylines[id].name).toBeTruthy();
    },
  );

  it('grows with the chosen length', () => {
    const count = (length: 'short' | 'standard' | 'long') =>
      storylineOutline('pitch', 'en', length, { title: 'T' }).length;
    expect([count('short'), count('standard'), count('long')]).toEqual([6, 9, 11]);
  });

  it('puts the user details on the cover', () => {
    const [cover] = storylineOutline('pitch', 'en', 'short', { title: 'Acme', author: 'Jane' });
    expect(cover).toBe('# Acme\nSeed round · 2027\nJane');
  });
});
