import type { Page } from './sdk';

export type TransitionPhase = {
  keyframes: Keyframe[] | PropertyIndexedKeyframes;
  easing?: string;
  duration?: number;
  delay?: number;
};

export type SlideTransition = {
  duration: number;
  easing?: string;
  enter?: TransitionPhase;
  exit?: TransitionPhase;
  morph?: boolean | MorphTransition;
  throughBackground?: boolean;
};

export type MorphTransition = {
  duration?: number;
  easing?: string;
  delay?: number;
};

export function resolveTransition(
  pages: Page[],
  index: number,
  moduleDefault?: SlideTransition,
): SlideTransition | undefined {
  return pages[index]?.transition ?? moduleDefault;
}

export function holdOpacity(phase: TransitionPhase | undefined): TransitionPhase | undefined {
  if (!phase) return phase;
  if (Array.isArray(phase.keyframes)) {
    return {
      ...phase,
      keyframes: phase.keyframes.map(({ opacity: _opacity, ...frame }) => frame),
    };
  }
  const { opacity: _opacity, ...keyframes } = phase.keyframes;
  return { ...phase, keyframes };
}

export type TransitionKind = 'morph' | 'fade' | 'slide' | 'zoom' | 'wipe' | 'custom';

export function describeTransition(transition: SlideTransition): {
  kind: TransitionKind;
  duration: number;
} {
  const duration = Math.max(
    phaseLength(transition.enter, transition.duration),
    phaseLength(transition.exit, transition.duration),
    transition.morph === true
      ? transition.duration
      : phaseLength(transition.morph || undefined, transition.duration),
  );
  if (transition.morph) return { kind: 'morph', duration };
  const frames = keyframeList(transition.enter?.keyframes ?? transition.exit?.keyframes);
  const props = new Set(frames.flatMap((frame) => Object.keys(frame)));
  for (const meta of ['offset', 'easing', 'composite']) props.delete(meta);
  const transforms = frames.map((frame) => String(frame.transform ?? '')).join(' ');
  let kind: TransitionKind = 'custom';
  if (props.has('clipPath')) kind = 'wipe';
  else if (/scale/.test(transforms)) kind = 'zoom';
  else if (/translate/.test(transforms)) kind = 'slide';
  else if (props.size === 1 && props.has('opacity')) kind = 'fade';
  return { kind, duration };
}

function phaseLength(
  phase: { duration?: number; delay?: number } | undefined,
  fallbackDuration: number,
): number {
  return phase ? (phase.duration ?? fallbackDuration) + (phase.delay ?? 0) : 0;
}

function keyframeList(keyframes: TransitionPhase['keyframes'] | undefined): Keyframe[] {
  if (!keyframes) return [];
  if (Array.isArray(keyframes)) return keyframes;
  const frame: Keyframe = {};
  for (const [key, value] of Object.entries(keyframes)) {
    frame[key] = Array.isArray(value) ? value.join(' ') : value;
  }
  return [frame];
}

export const TRANSITION_PRESETS: Record<string, SlideTransition> = {
  fade: {
    duration: 320,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    enter: { keyframes: [{ opacity: 0 }, { opacity: 1 }] },
    exit: { keyframes: [{ opacity: 1 }, { opacity: 0 }] },
  },
  slide: {
    duration: 360,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    enter: {
      keyframes: [
        { transform: 'translateX(60px)', opacity: 0 },
        { transform: 'translateX(0)', opacity: 1 },
      ],
    },
    exit: {
      keyframes: [
        { transform: 'translateX(0)', opacity: 1 },
        { transform: 'translateX(-60px)', opacity: 0 },
      ],
    },
  },
  zoom: {
    duration: 380,
    easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
    enter: {
      keyframes: [
        { transform: 'scale(0.94)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ],
    },
    exit: {
      keyframes: [
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(1.05)', opacity: 0 },
      ],
    },
  },
  morph: {
    duration: 500,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    morph: true,
    enter: { keyframes: [{ opacity: 0 }, { opacity: 1 }] },
    exit: { keyframes: [{ opacity: 1 }, { opacity: 0 }] },
  },
  flip: {
    duration: 450,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    enter: {
      keyframes: [
        { transform: 'perspective(1200px) rotateY(-30deg)', opacity: 0 },
        { transform: 'perspective(1200px) rotateY(0)', opacity: 1 },
      ],
    },
    exit: {
      keyframes: [
        { transform: 'perspective(1200px) rotateY(0)', opacity: 1 },
        { transform: 'perspective(1200px) rotateY(30deg)', opacity: 0 },
      ],
    },
  },
  dip: {
    duration: 760,
    easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
    throughBackground: true,
    enter: { keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 380, delay: 380 },
    exit: { keyframes: [{ opacity: 1 }, { opacity: 0 }], duration: 380 },
  },
  rise: {
    duration: 620,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    enter: {
      keyframes: [
        { transform: 'translateY(48px)', opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
    },
    exit: { keyframes: [{ opacity: 1 }, { opacity: 0 }], duration: 300 },
  },
  wipe: {
    duration: 700,
    easing: 'cubic-bezier(0.76, 0, 0.24, 1)',
    enter: {
      keyframes: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }],
    },
    exit: { keyframes: [{ opacity: 1 }, { opacity: 1 }] },
  },
  blur: {
    duration: 640,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    enter: {
      keyframes: [
        { filter: 'blur(18px)', opacity: 0, transform: 'scale(1.02)' },
        { filter: 'blur(0px)', opacity: 1, transform: 'scale(1)' },
      ],
    },
    exit: {
      keyframes: [
        { filter: 'blur(0px)', opacity: 1 },
        { filter: 'blur(12px)', opacity: 0 },
      ],
    },
  },
  none: {
    duration: 0,
  },
};

export type TransitionPreset = keyof typeof TRANSITION_PRESETS;

/** The preset a transition object came from, when it is one verbatim. */
export function presetNameOf(transition: SlideTransition | undefined): string | null {
  if (!transition) return null;
  const json = JSON.stringify(transition);
  for (const [name, preset] of Object.entries(TRANSITION_PRESETS))
    if (JSON.stringify(preset) === json) return name;
  return null;
}

export function resolvePresetOrCustom(
  presetOrTransition?: string | SlideTransition,
): SlideTransition | undefined {
  if (!presetOrTransition) return undefined;
  if (typeof presetOrTransition === 'string') {
    return TRANSITION_PRESETS[presetOrTransition.toLowerCase()] || TRANSITION_PRESETS.fade;
  }
  return presetOrTransition;
}
