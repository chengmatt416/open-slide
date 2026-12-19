import { describe, expect, it } from 'vitest';
import { parseAnimations } from '../animation/spec';
import { buildTimeline } from '../animation/timeline';
import { assignRoles, type Block, describePage } from './roles';
import { choreograph, MOTION_STYLE_IDS, suggestDeckStyle, suggestStyle } from './styles';

const block = (loc: string, over: Partial<Block>): Block & { ref: string } => ({
  loc,
  kind: 'text',
  rect: { x: 160, y: 400, w: 800, h: 60 },
  fontSize: 32,
  text: 'Body copy',
  uppercase: false,
  tracked: false,
  siblingKey: '',
  ref: loc,
  ...over,
});

const page = [
  block('1:1', {
    text: 'Q3 RESULTS',
    fontSize: 20,
    uppercase: true,
    rect: { x: 160, y: 150, w: 300, h: 26 },
  }),
  block('2:1', {
    text: 'Revenue grew across every region',
    fontSize: 96,
    rect: { x: 160, y: 200, w: 1400, h: 230 },
  }),
  block('3:1', {
    text: 'Driven by new markets',
    fontSize: 40,
    rect: { x: 160, y: 450, w: 900, h: 50 },
  }),
  block('4:1', {
    text: 'North America',
    siblingKey: 'p|li',
    rect: { x: 160, y: 600, w: 500, h: 40 },
  }),
  block('4:1', { text: 'Europe', siblingKey: 'p|li', rect: { x: 160, y: 660, w: 500, h: 40 } }),
  block('4:1', { text: 'Asia', siblingKey: 'p|li', rect: { x: 160, y: 720, w: 500, h: 40 } }),
  block('9:1', { text: '07', fontSize: 18, rect: { x: 1760, y: 1000, w: 40, h: 22 } }),
];

describe('assignRoles', () => {
  it('reads a page like a designer', () => {
    const roles = Object.fromEntries(assignRoles(page).map((b) => [b.text, b.role]));
    expect(roles).toMatchObject({
      'Q3 RESULTS': 'eyebrow',
      'Revenue grew across every region': 'title',
      'Driven by new markets': 'subtitle',
      Europe: 'item',
      '07': 'chrome',
    });
  });

  it('treats a huge number as a statistic', () => {
    const roled = assignRoles([
      block('1:1', { text: '42%', fontSize: 220, rect: { x: 160, y: 200, w: 600, h: 260 } }),
      block('2:1', { text: 'of teams ship weekly', fontSize: 40 }),
    ]);
    expect(roled[0].role).toBe('stat');
    expect(describePage(roled, 3, 10).hasStat).toBe(true);
  });
});

describe('choreograph', () => {
  const roled = assignRoles(page);
  const shape = describePage(roled, 2, 8);

  it.each(MOTION_STYLE_IDS)('%s writes valid animations for every moving block', (style) => {
    const entries = choreograph(roled, { style, pacing: 'balanced', reveal: 'auto' }, shape);
    expect(entries.map((e) => e.loc)).toEqual(
      ['1:1', '2:1', '3:1', '4:1'].sort(
        (a, b) => entries.findIndex((e) => e.loc === a) - entries.findIndex((e) => e.loc === b),
      ),
    );
    expect(entries.some((e) => e.loc === '9:1')).toBe(false);
    for (const e of entries) expect(parseAnimations(e.value)).toHaveLength(1);
  });

  it('plays automatically in sequence, list copies staggered', () => {
    const entries = choreograph(
      roled,
      { style: 'editorial', pacing: 'balanced', reveal: 'auto' },
      shape,
    );
    const specs = entries.map((e) => parseAnimations(e.value)[0]);
    expect(specs.every((s) => s.trigger === 'with')).toBe(true);
    const delays = specs.map((s) => s.delay);
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
    expect(entries.find((e) => e.loc === '4:1')?.value).toMatch(/stagger=80/);
    const timeline = buildTimeline(specs.map((spec, i) => ({ target: i, specs: [spec] })));
    expect(timeline.auto).toBe(true);
    expect(timeline.groups).toBe(1);
  });

  it('builds the body on click but keeps the header together', () => {
    const entries = choreograph(
      roled,
      { style: 'keynote', pacing: 'balanced', reveal: 'click' },
      shape,
    );
    const byLoc = Object.fromEntries(entries.map((e) => [e.loc, parseAnimations(e.value)[0]]));
    expect(byLoc['2:1'].trigger).toBe('with');
    expect(byLoc['4:1'].trigger).toBe('click');
    expect(entries.find((e) => e.loc === '4:1')?.value).not.toMatch(/stagger/);
  });

  it('leads with a figure that has no title over it', () => {
    const roled = assignRoles([
      block('1:1', { text: '42%', fontSize: 260, rect: { x: 160, y: 140, w: 600, h: 260 } }),
      block('2:1', { text: 'of teams now ship every week', fontSize: 48, rect: { x: 160, y: 440, w: 1000, h: 60 } }),
    ]);
    const entries = choreograph(roled, { style: 'editorial', pacing: 'balanced', reveal: 'auto' });
    expect(entries[0].loc).toBe('1:1');
  });

  it('slows down with relaxed pacing', () => {
    const at = (pacing: 'relaxed' | 'brisk') =>
      parseAnimations(
        choreograph(roled, { style: 'editorial', pacing, reveal: 'auto' }, shape)[1].value,
      )[0];
    expect(at('relaxed').duration).toBeGreaterThan(at('brisk').duration);
  });

  it('never builds an opening page on click', () => {
    const opener = { ...shape, opener: true };
    const entries = choreograph(
      roled,
      { style: 'keynote', pacing: 'balanced', reveal: 'click' },
      opener,
    );
    expect(entries.every((e) => parseAnimations(e.value)[0].trigger === 'with')).toBe(true);
  });
});

describe('suggestions', () => {
  const base = {
    items: 0,
    hasStat: false,
    hasHero: false,
    hasMedia: false,
    textHeavy: false,
    opener: false,
  };
  it('suggests by content', () => {
    expect(suggestStyle({ ...base, items: 4 })).toBe('cascade');
    expect(suggestStyle({ ...base, hasStat: true })).toBe('keynote');
    expect(suggestStyle({ ...base, opener: true, hasHero: true })).toBe('cinematic');
    expect(suggestStyle(base)).toBe('editorial');
  });
  it('keeps one style for a deck', () => {
    expect(suggestDeckStyle([{ ...base, items: 4 }, { ...base, items: 3 }, base])).toBe('cascade');
    expect(suggestDeckStyle([base, base, base])).toBe('editorial');
  });
});
