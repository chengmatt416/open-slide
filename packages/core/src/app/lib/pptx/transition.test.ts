import { describe, expect, it } from 'vitest';
import { TRANSITION_PRESETS } from '../transition';
import { sceneTransition, transitionXml } from './transition';

describe('sceneTransition', () => {
  it('maps every preset', () => {
    expect(sceneTransition(TRANSITION_PRESETS.fade)).toEqual({ kind: 'fade', duration: 320 });
    expect(sceneTransition(TRANSITION_PRESETS.dip)?.kind).toBe('dip');
    expect(sceneTransition(TRANSITION_PRESETS.slide)?.kind).toBe('push');
    expect(sceneTransition(TRANSITION_PRESETS.wipe)?.kind).toBe('wipe');
    expect(sceneTransition(TRANSITION_PRESETS.morph)?.kind).toBe('morph');
    expect(sceneTransition(TRANSITION_PRESETS.none)).toBeNull();
    expect(sceneTransition(undefined)).toBeNull();
  });

  it('writes PowerPoint transitions, morph with a fallback', () => {
    expect(transitionXml({ kind: 'dip', duration: 760 })).toBe(
      '<p:transition spd="med"><p:fade thruBlk="1"/></p:transition>',
    );
    const morph = transitionXml({ kind: 'morph', duration: 1200 });
    expect(morph).toContain('Requires="p159"');
    expect(morph).toContain(
      '<mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback>',
    );
  });
});
