import { describe, expect, it } from 'vitest';
import {
  type DeckSpeakers,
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
    0: [{ speaker: 'ada', notes: 'Open strong' }],
    1: [{ speaker: 'ada' }, { speaker: 'bob' }],
    3: [{ speaker: 'bob', notes: 'Demo' }],
  },
};

describe('deck speakers', () => {
  it('drops unknown speakers, duplicate names and malformed pages', () => {
    const clean = normalizeSpeakers({
      speakers: [
        { id: 'ada', name: ' Ada ' },
        { id: 'dup', name: 'Ada' },
        { id: '../x', name: 'Bad id' },
        { id: 'bob', name: '' },
      ],
      pages: {
        0: [{ speaker: 'ada', notes: '  ' }, { speaker: 'ada' }, { speaker: 'ghost' }],
        x: [{ speaker: 'ada' }],
        2: 'nope',
      },
    });
    expect(clean).toEqual({
      speakers: [{ id: 'ada', name: 'Ada' }],
      pages: { 0: [{ speaker: 'ada' }] },
    });
    expect(normalizeSpeakers(null)).toEqual({ speakers: [], pages: {} });
  });

  it('lists the speakers of a page with their names and notes', () => {
    expect(speakersOnPage(deck, 1).map((s) => s.name)).toEqual(['Ada', 'Bob']);
    expect(speakersOnPage(deck, 3)).toEqual([{ speaker: 'bob', name: 'Bob', notes: 'Demo' }]);
    expect(speakersOnPage(deck, 2)).toEqual([]);
  });

  it('follows pages when they are reordered, duplicated, added or removed', () => {
    expect(remapPages(deck, [1, 0, 2, 3]).pages[1]).toEqual(deck.pages[0]);
    const duplicated = remapPages(deck, [0, 0, 1, 2, 3]);
    expect(duplicated.pages[0]).toEqual(duplicated.pages[1]);
    expect(remapPages(deck, [0, -1, 1, 2, 3]).pages[1]).toBeUndefined();
    expect(Object.keys(remapPages(deck, [0, 2, 3]).pages)).toEqual(['0', '2']);
  });

  it('clears a page and deletes a speaker everywhere', () => {
    expect(setPageSpeakers(deck, 0, []).pages[0]).toBeUndefined();
    const withoutBob = removeSpeaker(deck, 'bob');
    expect(withoutBob.speakers).toEqual([{ id: 'ada', name: 'Ada' }]);
    expect(withoutBob.pages).toEqual({ 0: deck.pages[0], 1: [{ speaker: 'ada' }] });
  });

  it('turns the assignments into a live session plan', () => {
    const withPriority = setPageSpeakers(deck, 1, [
      { speaker: 'ada', priority: 3 },
      { speaker: 'bob' },
    ]);
    expect(toPlan(withPriority, 2)).toEqual([
      { name: 'Ada', priorities: { 0: 1, 1: 3 }, notes: { 0: 'Open strong' } },
      { name: 'Bob', priorities: { 1: 1 }, notes: {} },
    ]);
    expect(
      normalizeSpeakers({ ...deck, pages: { 0: [{ speaker: 'ada', priority: 500 }] } }).pages,
    ).toEqual({ 0: [{ speaker: 'ada', priority: 99 }] });
  });
});
