import { describe, expect, it } from 'vitest';
import { setTransitionInSource } from './transition-ops';

const deck = `const Cover = () => <h1>Hi</h1>;
export function Agenda() {
  return <p>List</p>;
}

export default [Cover, Agenda];
`;

describe('setTransitionInSource', () => {
  it('adds, replaces and removes the deck transition', () => {
    const added = setTransitionInSource(deck, null, 'fade') as string;
    expect(added).toContain('export const transition = {');
    expect(added).toContain('"duration": 320');
    const replaced = setTransitionInSource(added, null, 'dip') as string;
    expect(replaced.match(/export const transition/g)).toHaveLength(1);
    expect(replaced).toContain('"throughBackground": true');
    expect(setTransitionInSource(replaced, null, null)).toBe(deck.replace(/\s*$/, '\n\n'));
  });

  it('sets one page after its declaration', () => {
    const next = setTransitionInSource(deck, 1, 'wipe') as string;
    expect(next).toMatch(/return <p>List<\/p>;\n}\nAgenda\.transition = \{/);
    const again = setTransitionInSource(next, 1, 'blur') as string;
    expect(again.match(/Agenda\.transition/g)).toHaveLength(1);
    expect(setTransitionInSource(again, 1, null)).toBe(deck);
  });

  it('refuses unknown presets and pages', () => {
    expect(setTransitionInSource(deck, null, 'warp')).toBeNull();
    expect(setTransitionInSource(deck, 5, 'fade')).toBeNull();
  });
});
