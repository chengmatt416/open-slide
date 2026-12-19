import { describeTransition, presetNameOf, type SlideTransition } from '../transition';
import type { SceneTransition, SceneTransitionKind } from './scene';

const BY_PRESET: Record<string, SceneTransitionKind> = {
  fade: 'fade',
  dip: 'dip',
  blur: 'fade',
  flip: 'fade',
  slide: 'push',
  rise: 'cover',
  zoom: 'zoom',
  wipe: 'wipe',
  morph: 'morph',
};

/** The closest PowerPoint transition for a page's transition, or null for none. */
export function sceneTransition(transition: SlideTransition | undefined): SceneTransition | null {
  if (!transition) return null;
  const { kind, duration } = describeTransition(transition);
  if (duration <= 0) return null;
  const preset = presetNameOf(transition);
  if (preset && BY_PRESET[preset]) return { kind: BY_PRESET[preset], duration };
  if (kind === 'morph') return { kind: 'morph', duration };
  if (kind === 'slide') return { kind: 'push', duration };
  if (kind === 'zoom') return { kind: 'zoom', duration };
  if (kind === 'wipe') return { kind: 'wipe', duration };
  return { kind: transition.throughBackground ? 'dip' : 'fade', duration };
}

const EFFECT: Record<SceneTransitionKind, string> = {
  fade: '<p:fade/>',
  dip: '<p:fade thruBlk="1"/>',
  push: '<p:push dir="l"/>',
  cover: '<p:cover dir="u"/>',
  zoom: '<p:zoom dir="in"/>',
  wipe: '<p:wipe dir="r"/>',
  morph: '<p:fade/>',
};

const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const NS_P159 = 'http://schemas.microsoft.com/office/powerpoint/2015/09/main';

function speed(duration: number) {
  return duration <= 450 ? 'fast' : duration <= 800 ? 'med' : 'slow';
}

/**
 * `<p:transition>` for a slide. Morph is only understood by PowerPoint 2019
 * and later, so it rides in markup-compatibility with a fade for the rest.
 */
export function transitionXml(transition: SceneTransition | null | undefined): string {
  if (!transition) return '';
  const spd = speed(transition.duration);
  const plain = `<p:transition spd="${spd}">${EFFECT[transition.kind]}</p:transition>`;
  if (transition.kind !== 'morph') return plain;
  return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:p159="${NS_P159}" Requires="p159"><p:transition spd="${spd}"><p159:morph option="byObject"/></p:transition></mc:Choice><mc:Fallback>${plain}</mc:Fallback></mc:AlternateContent>`;
}
