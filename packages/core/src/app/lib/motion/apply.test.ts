import { describe, expect, it } from 'vitest';
import { diffPlan, mergeChanges, toEdits } from './apply';

describe('diffPlan', () => {
  it('sets new values, clears stale ones and skips what already matches', () => {
    const existing = new Map([
      ['3:5', 'fade'],
      ['4:5', 'lift order=1'],
    ]);
    const change = diffPlan(
      [
        { loc: '3:5', value: 'fade' },
        { loc: '7:5', value: 'lift order=0' },
      ],
      existing,
    );
    expect(change.entries).toEqual([
      { loc: '7:5', value: 'lift order=0' },
      { loc: '4:5', value: null },
    ]);
    expect(change.previous).toEqual([
      { loc: '7:5', value: null },
      { loc: '4:5', value: 'lift order=1' },
    ]);
  });

  it('keeps the first page for a shared location', () => {
    const merged = mergeChanges([
      { entries: [{ loc: '9:1', value: 'fade' }], previous: [{ loc: '9:1', value: null }] },
      { entries: [{ loc: '9:1', value: 'pop' }], previous: [{ loc: '9:1', value: null }] },
    ]);
    expect(merged.entries).toEqual([{ loc: '9:1', value: 'fade' }]);
  });

  it('turns locations into set-animate edits', () => {
    expect(
      toEdits([
        { loc: '12:4', value: null },
        { loc: 'bad', value: 'fade' },
      ]),
    ).toEqual([{ line: 12, column: 4, ops: [{ kind: 'set-animate', value: null }] }]);
  });
});
