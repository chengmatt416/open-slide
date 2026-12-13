import { describe, expect, it } from 'vitest';
import { motionFor } from './keyframes';
import { defaultSpec, GPU_EFFECTS } from './spec';

const base = { visible: true, x: 0, y: 0, scale: 1 };
const away = { left: 500, right: 500, top: 300, bottom: 300 };

describe('motionFor', () => {
  it('gives every shader effect CSS keyframes to fall back on', () => {
    for (const effect of Object.keys(GPU_EFFECTS) as (keyof typeof GPU_EFFECTS)[]) {
      const { keyframes, options } = motionFor(defaultSpec(effect), base, away, 0);
      expect(keyframes.length, effect).toBeGreaterThan(0);
      expect(options.duration, effect).toBeGreaterThan(0);
    }
  });

  it('plays an exit as its entrance reversed and holds the end', () => {
    const entrance = motionFor(defaultSpec('burn'), base, away, 0);
    const exit = motionFor(defaultSpec('burn-out'), base, away, 120);
    expect(exit.options).toMatchObject({ fill: 'forwards', delay: 120 });
    expect(exit.keyframes.map((k) => k.offset)).toEqual(
      entrance.keyframes.map((k) => 1 - (k.offset as number)).reverse(),
    );
  });
});
