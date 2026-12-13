import { describe, expect, it } from 'vitest';
import { animate, gpuShaderOf, parseAnimations, serializeAnimations, specToStep } from './spec';

describe('parseAnimations', () => {
  it('reads effects with options and skips what it does not know', () => {
    const [fly, pulse, fade] = parseAnimations(
      'fly-in from=left duration=0.8s delay=200 easing=back; bogus; pulse trigger=after repeat=3 from=left; fade-out trigger=with',
    );
    expect(fly).toMatchObject({
      effect: 'fly-in',
      kind: 'entrance',
      trigger: 'click',
      direction: 'left',
      duration: 800,
      delay: 200,
      easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    });
    expect(pulse).toMatchObject({
      kind: 'emphasis',
      trigger: 'after',
      repeat: 3,
      direction: undefined,
    });
    expect(fade).toMatchObject({ kind: 'exit', trigger: 'with', duration: 500 });
  });

  it('keeps defaults for invalid values', () => {
    const [wipe] = parseAnimations('wipe from=north duration=fast easing=wobbly order=-3 x=1');
    expect(wipe).toMatchObject({
      direction: 'left',
      duration: 600,
      easing: 'ease-in-out',
      order: 0,
    });
    expect(parseAnimations('move x=120 y=-40.5')[0]).toMatchObject({ x: 120, y: -40.5 });
    expect(parseAnimations(undefined)).toEqual([]);
  });

  it('round-trips through animate()', () => {
    const props = animate(
      { effect: 'fly-out', to: 'right', trigger: 'after', delay: 100 },
      'pulse',
      { effect: 'grow', scale: 1.5, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    );
    expect(props['data-animate']).toBe(
      'fly-out to=right trigger=after delay=100; pulse; grow easing=cubic-bezier(0.2,0,0,1) scale=1.5',
    );
    const parsed = parseAnimations(props['data-animate']);
    expect(parsed.map((spec) => spec.effect)).toEqual(['fly-out', 'pulse', 'grow']);
    expect(parsed[0].direction).toBe('right');
    expect(parsed[2]).toMatchObject({ scale: 1.5, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    expect(serializeAnimations([])).toBe('');
  });

  it('writes back only what differs from the defaults', () => {
    const source = 'fly-out to=left trigger=after duration=900 easing=back; wipe; grow scale=1.25';
    const steps = parseAnimations(source).map(specToStep);
    expect(serializeAnimations(steps)).toBe(
      'fly-out to=left trigger=after duration=900 easing=back; wipe; grow',
    );
  });

  it('reads shader effects with their kinds, shaders and colours', () => {
    const [burn, out, shimmer] = parseAnimations(
      'burn color=#ff0000; dissolve-out; shimmer repeat=2',
    );
    expect(burn).toMatchObject({ effect: 'burn', kind: 'entrance', color: '#ff0000' });
    expect(out).toMatchObject({ effect: 'dissolve-out', kind: 'exit', color: '#7fd8ff' });
    expect(shimmer).toMatchObject({ kind: 'emphasis', repeat: 2, color: '#ffffff' });
    expect([burn, out, shimmer].map((spec) => gpuShaderOf(spec.effect))).toEqual([
      'burn',
      'dissolve',
      'shimmer',
    ]);
    expect(gpuShaderOf('fade')).toBeUndefined();
  });
});
