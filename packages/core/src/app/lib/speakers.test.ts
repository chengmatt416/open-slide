import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AUDIENCE,
  type DeckSpeakers,
  isEmptySpeakers,
  normalizeSpeakers,
  remapPages,
  removeSpeaker,
  setPageSpeakers,
  speakersOnPage,
  toPlan,
} from './speakers';

const deck: DeckSpeakers = {
  speakers: [
    { id: 'ada', name: 'Ada' },
    { id: 'bob', name: 'Bob' },
  ],
  pages: {
    0: [{ speaker: 'ada', priority: 5, notes: 'Open' }],
    1: [
      { speaker: 'ada', priority: 2 },
      { speaker: 'bob', priority: 2 },
    ],
    3: [{ speaker: 'bob', priority: 1, notes: 'Demo' }],
  },
};

describe('deck speakers', () => {
  it('drops unknown speakers, duplicate names and out-of-range values', () => {
    const clean = normalizeSpeakers({
      speakers: [
        { id: 'ada', name: ' Ada ' },
        { id: 'dup', name: 'Ada' },
        { id: 'bad id!', name: 'Nope' },
        { id: 'bob', name: 'Bob' },
        'junk',
      ],
      pages: {
        '0': [
          { speaker: 'ada', priority: 500, notes: 'hi' },
          { speaker: 'ada', priority: 3 },
          { speaker: 'ghost', priority: 3 },
        ],
        '2': [{ speaker: 'bob', priority: 'x', notes: '   ' }],
        x: [{ speaker: 'bob' }],
        '5': 'nope',
      },
    });
    expect(clean.speakers.map((s) => s.name)).toEqual(['Ada', 'Bob']);
    expect(clean.pages).toEqual({
      0: [{ speaker: 'ada', priority: 99, notes: 'hi' }],
      2: [{ speaker: 'bob', priority: 1 }],
    });
    expect(normalizeSpeakers('x')).toEqual({ speakers: [], pages: {} });
  });
  it('lists the speakers of a page with their names', () => {
    expect(speakersOnPage(deck, 1).map((s) => [s.name, s.priority])).toEqual([
      ['Ada', 2],
      ['Bob', 2],
    ]);
    expect(speakersOnPage(deck, 2)).toEqual([]);
  });
  it('turns assignments into the live plan, ignoring pages the deck no longer has', () => {
    expect(toPlan(deck, 3)).toEqual([
      { name: 'Ada', priorities: { 0: 5, 1: 2 }, notes: { 0: 'Open' } },
      { name: 'Bob', priorities: { 1: 2 }, notes: {} },
    ]);
  });
  it('moves assignments with their pages when pages are inserted, duplicated, deleted or reordered', () => {
    const moved = remapPages(deck, [0, 0, -1, 1, 3]);
    expect(Object.keys(moved.pages).map(Number)).toEqual([0, 1, 3, 4]);
    expect(moved.pages[1]).toEqual(deck.pages[0]);
    expect(moved.pages[3]).toEqual(deck.pages[1]);
    expect(remapPages(deck, [3, 1]).pages).toEqual({ 0: deck.pages[3], 1: deck.pages[1] });
    const copy = remapPages(deck, [0, 0]);
    copy.pages[0][0].priority = 9;
    expect(copy.pages[1][0].priority).toBe(5);
  });
  it('removes a speaker from every page and drops pages left empty', () => {
    const next = removeSpeaker(deck, 'bob');
    expect(next.speakers.map((s) => s.id)).toEqual(['ada']);
    expect(next.pages[1]).toEqual([{ speaker: 'ada', priority: 2 }]);
    expect(next.pages[3]).toBeUndefined();
  });
});

describe('audience QR', () => {
  it('keeps valid settings and drops the rest', () => {
    const deck = normalizeSpeakers({
      speakers: [],
      pages: {},
      audience: {
        place: 'bottom-left',
        size: 'xl',
        theme: 'accent',
        captions: ['ja', 'en', 'ja', 'klingon'],
        text: '  Scan me  ',
        lang: 'zh-TW',
      },
    });
    expect(deck.audience).toEqual({
      place: 'bottom-left',
      size: 'md',
      theme: 'accent',
      captions: ['ja', 'en'],
      text: 'Scan me',
      lang: 'zh-TW',
    });
    expect(isEmptySpeakers(deck)).toBe(false);
    expect(isEmptySpeakers({ speakers: [], pages: {}, audience: { ...DEFAULT_AUDIENCE } })).toBe(
      true,
    );
  });

  it('survives page and speaker edits', () => {
    const deck = normalizeSpeakers({
      speakers: [{ id: 'a', name: 'Ada' }],
      pages: { 0: [{ speaker: 'a', priority: 1 }] },
      audience: { captions: ['es'] },
    });
    expect(remapPages(deck, [0]).audience?.captions).toEqual(['es']);
    expect(setPageSpeakers(deck, 1, []).audience?.captions).toEqual(['es']);
    expect(removeSpeaker(deck, 'a').audience?.captions).toEqual(['es']);
  });
});
