import { describe, expect, it } from 'vitest';
import { parseAnimations } from './spec';
import { buildTimeline, clickCount, settledGroups, stateAt } from './timeline';

const page = (...items: [string, string][]) =>
  buildTimeline(items.map(([target, source]) => ({ target, specs: parseAnimations(source) })));

describe('buildTimeline', () => {
  it('groups by click and times with/after from the previous animation', () => {
    const timeline = page(
      ['title', 'fade duration=400'],
      ['logo', 'zoom trigger=with delay=100 duration=500'],
      ['tag', 'pulse trigger=after duration=300 repeat=2'],
      ['chart', 'wipe'],
    );
    expect(timeline.groups).toBe(2);
    expect(clickCount(timeline)).toBe(2);
    expect(
      timeline.entries.map(({ target, group, start, end }) => [target, group, start, end]),
    ).toEqual([
      ['title', 0, 0, 400],
      ['logo', 0, 100, 600],
      ['tag', 0, 600, 1200],
      ['chart', 1, 0, 600],
    ]);
  });

  it('plays a leading with/after group when the page opens', () => {
    const timeline = page(['a', 'fade trigger=after'], ['b', 'fly-in']);
    expect(timeline.auto).toBe(true);
    expect(clickCount(timeline)).toBe(1);
    expect(settledGroups(timeline, 0)).toBe(1);
    expect(settledGroups(timeline, 5)).toBe(2);
  });

  it('honours explicit order before document order', () => {
    const timeline = page(['a', 'fade'], ['b', 'fade order=1'], ['c', 'fade order=0']);
    expect(timeline.entries.map((e) => e.target)).toEqual(['c', 'b', 'a']);
  });

  it('works out where each element rests after a number of groups', () => {
    const timeline = page(['a', 'fade; move x=100 y=-20; grow scale=2; fade-out'], ['b', 'pulse']);
    const at = (played: number) => Object.fromEntries(stateAt(timeline, played));
    expect(at(0)).toEqual({
      a: { visible: false, x: 0, y: 0, scale: 1 },
      b: { visible: true, x: 0, y: 0, scale: 1 },
    });
    expect(at(3).a).toEqual({ visible: true, x: 100, y: -20, scale: 2 });
    expect(at(4).a.visible).toBe(false);
  });
});
