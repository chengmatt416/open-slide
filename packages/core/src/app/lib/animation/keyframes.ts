import { type AnimationDirection, type AnimationSpec, type EntranceEffect, EXIT_OF } from './spec';
import type { TargetState } from './timeline';

/** Distance in canvas pixels that moves the element fully past each edge of the page. */
export type Offscreen = { left: number; right: number; top: number; bottom: number };

export type Motion = { keyframes: Keyframe[]; options: KeyframeAnimationOptions };

const px = (x: number, y: number) => `${round(x)}px ${round(y)}px`;
const round = (n: number) => Math.round(n * 100) / 100;

function flyVector(direction: AnimationDirection | undefined, away: Offscreen): [number, number] {
  const d = direction ?? 'bottom';
  const dx = d.includes('left') ? -away.left : d.includes('right') ? away.right : 0;
  const dy = d.includes('top') ? -away.top : d.includes('bottom') ? away.bottom : 0;
  return [dx, dy];
}

const WIPE: Record<string, string> = {
  left: 'inset(0 100% 0 0)',
  right: 'inset(0 0 0 100%)',
  top: 'inset(0 0 100% 0)',
  bottom: 'inset(100% 0 0 0)',
};

// Frames an entrance starts from. A lone frame at offset 0 eases into the
// element's own styles, so authored opacity, rotation or filters survive.
function entranceFrames(
  effect: EntranceEffect,
  spec: AnimationSpec,
  base: TargetState,
  away: Offscreen,
): Keyframe[] {
  const at = (dx: number, dy: number) => px(base.x + dx, base.y + dy);
  switch (effect) {
    case 'appear':
    case 'fade':
      return [{ opacity: 0, offset: 0 }];
    case 'fly-in': {
      const [dx, dy] = flyVector(spec.direction, away);
      return [{ translate: at(dx, dy), offset: 0 }];
    }
    case 'float-in':
      return [{ opacity: 0, translate: at(0, spec.direction === 'top' ? -60 : 60), offset: 0 }];
    case 'rise-up':
      return [
        { opacity: 0, translate: at(0, 160), offset: 0 },
        { opacity: 1, translate: at(0, -14), offset: 0.8 },
        { translate: at(0, 0), offset: 1 },
      ];
    case 'wipe':
      return [{ clipPath: WIPE[spec.direction ?? 'left'] }, { clipPath: 'inset(0 0 0 0)' }];
    case 'split':
      return [
        {
          clipPath: spec.direction === 'horizontal' ? 'inset(50% 0 50% 0)' : 'inset(0 50% 0 50%)',
        },
        { clipPath: 'inset(0 0 0 0)' },
      ];
    case 'circle':
      return [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }];
    case 'zoom':
      return [{ opacity: 0, scale: `${base.scale * 0.3}`, offset: 0 }];
    case 'grow-turn':
      return [{ opacity: 0, scale: '0', rotate: '-90deg', offset: 0 }];
    case 'swivel':
      return [{ opacity: 0, rotate: 'y 90deg', offset: 0 }];
    case 'flip':
      return [{ opacity: 0, rotate: 'x 90deg', offset: 0 }];
    case 'bounce': {
      const drop = -away.top;
      return [
        { translate: at(0, drop), offset: 0, easing: 'ease-in' },
        { translate: at(0, 0), offset: 0.45, easing: 'ease-out' },
        { translate: at(0, -70), offset: 0.63, easing: 'ease-in' },
        { translate: at(0, 0), offset: 0.8, easing: 'ease-out' },
        { translate: at(0, -22), offset: 0.9, easing: 'ease-in' },
        { translate: at(0, 0), offset: 1 },
      ];
    }
    case 'drop':
      return [{ opacity: 0, translate: at(0, -120), offset: 0 }];
    case 'blur-in':
      return [{ opacity: 0, filter: 'blur(24px)', offset: 0 }];
    case 'spin-in':
      return [{ opacity: 0, rotate: '-360deg', scale: `${base.scale * 0.2}`, offset: 0 }];
    // CSS stand-ins for the shader effects, used without WebGPU.
    case 'dissolve':
      return [{ opacity: 0, filter: 'blur(10px) saturate(0.4)', offset: 0 }];
    case 'burn':
      return [
        { opacity: 0, filter: FIRE, offset: 0 },
        { opacity: 1, filter: FIRE, offset: 0.55 },
      ];
    case 'pixelate':
      return [{ opacity: 0, filter: 'blur(16px) contrast(2)', offset: 0, easing: 'steps(6)' }];
    case 'ripple':
      return [{ opacity: 0, scale: `${base.scale * 0.6}`, filter: 'blur(8px)', offset: 0 }];
    case 'glitch':
      return [
        { opacity: 0, offset: 0 },
        {
          opacity: 1,
          translate: at(-14, 0),
          filter: 'hue-rotate(90deg) saturate(3)',
          offset: 0.15,
        },
        { opacity: 0.4, translate: at(10, 0), offset: 0.3 },
        {
          opacity: 1,
          translate: at(-6, 0),
          filter: 'hue-rotate(-70deg) saturate(2)',
          offset: 0.45,
        },
        { translate: at(4, 0), offset: 0.6 },
      ];
    case 'melt':
      return [
        { clipPath: 'inset(0 0 100% 0)', translate: at(0, -60) },
        { clipPath: 'inset(0 0 0 0)', translate: at(0, 0) },
      ];
    case 'lift':
      return [{ opacity: 0, translate: at(0, 28), offset: 0 }];
    case 'settle':
      return [{ opacity: 0, scale: `${base.scale * 1.06}`, filter: 'blur(6px)', offset: 0 }];
    case 'focus':
      return [{ opacity: 0, filter: 'blur(14px)', offset: 0 }];
    case 'reveal': {
      const d = spec.direction ?? 'bottom';
      const [dx, dy] =
        d === 'left' ? [-28, 0] : d === 'right' ? [28, 0] : d === 'top' ? [0, -28] : [0, 28];
      return [
        { clipPath: REVEAL[d] ?? REVEAL.bottom, translate: at(dx, dy), offset: 0 },
        { clipPath: 'inset(0 0 0 0)', translate: at(0, 0), offset: 1 },
      ];
    }
    case 'drift': {
      const d = spec.direction ?? 'right';
      const [dx, dy] =
        d === 'left' ? [-56, 0] : d === 'right' ? [56, 0] : d === 'top' ? [0, -40] : [0, 40];
      return [{ opacity: 0, translate: at(dx, dy), offset: 0 }];
    }
    case 'pop':
      return [{ opacity: 0, scale: `${base.scale * 0.86}`, offset: 0 }];
  }
}

// The edge a line of type rises out of: the clip opens away from it.
const REVEAL: Record<string, string> = {
  bottom: 'inset(0 0 100% 0)',
  top: 'inset(100% 0 0 0)',
  left: 'inset(0 0 0 100%)',
  right: 'inset(0 100% 0 0)',
};

const FIRE = 'sepia(1) saturate(4) hue-rotate(-20deg) brightness(1.6)';

function reverse(frames: Keyframe[]): Keyframe[] {
  if (frames.length === 1) return [{ ...frames[0], offset: 1 }];
  return frames
    .map((frame, i) => ({
      ...frame,
      offset: 1 - ((frame.offset as number | undefined) ?? i / (frames.length - 1)),
    }))
    .reverse();
}

function emphasisFrames(spec: AnimationSpec, base: TargetState): Keyframe[] {
  const s = base.scale;
  const at = (dx: number, dy: number) => px(base.x + dx, base.y + dy);
  switch (spec.effect) {
    case 'pulse':
      return [{ scale: `${s}` }, { scale: `${s * 1.08}` }, { scale: `${s}` }];
    case 'grow':
      return [{ scale: `${s}` }, { scale: `${s * spec.scale}` }];
    case 'spin':
      return [{ rotate: '0deg' }, { rotate: '360deg' }];
    case 'teeter':
      return ['0deg', '5deg', '-5deg', '5deg', '-5deg', '0deg'].map((rotate) => ({ rotate }));
    case 'shake':
      return [0, -14, 14, -10, 10, -5, 5, 0].map((dx) => ({ translate: at(dx, 0) }));
    case 'jump':
      return [
        { translate: at(0, 0), easing: 'ease-out' },
        { translate: at(0, -36), easing: 'ease-in' },
        { translate: at(0, 0), easing: 'ease-out' },
        { translate: at(0, -12), easing: 'ease-in' },
        { translate: at(0, 0) },
      ];
    case 'flash':
      return [1, 0.15, 1, 0.15, 1].map((opacity) => ({ opacity }));
    case 'glow': {
      const color = spec.color ?? 'currentColor';
      return [
        { filter: `drop-shadow(0 0 0 ${color})` },
        { filter: `drop-shadow(0 0 28px ${color})` },
        { filter: `drop-shadow(0 0 0 ${color})` },
      ];
    }
    case 'highlight':
      return [
        { filter: 'brightness(1) saturate(1)' },
        { filter: 'brightness(1.5) saturate(1.4)' },
        { filter: 'brightness(1) saturate(1)' },
      ];
    case 'shimmer':
      return [
        { filter: 'brightness(1)' },
        { filter: 'brightness(1.45) saturate(1.2)' },
        { filter: 'brightness(1)' },
      ];
    case 'wobble':
      return [
        [1, 1],
        [1.06, 0.94],
        [0.95, 1.05],
        [1.03, 0.97],
        [0.99, 1.01],
        [1, 1],
      ].map(([x, y]) => ({ scale: `${s * x} ${s * y}` }));
    default:
      return [];
  }
}

/**
 * The Web Animations keyframes and timing for one animation. `base` is where
 * the element rests before it plays; `start` is its offset within the click.
 */
export function motionFor(
  spec: AnimationSpec,
  base: TargetState,
  away: Offscreen,
  start: number,
): Motion {
  const options: KeyframeAnimationOptions = {
    duration: spec.duration,
    delay: start,
    easing: spec.easing,
  };
  switch (spec.kind) {
    case 'entrance':
      return {
        keyframes: entranceFrames(spec.effect as EntranceEffect, spec, base, away),
        options: { ...options, fill: 'backwards' },
      };
    case 'exit': {
      const effect = EXIT_OF[spec.effect as keyof typeof EXIT_OF];
      return {
        keyframes: reverse(entranceFrames(effect, spec, base, away)),
        options: { ...options, fill: 'forwards' },
      };
    }
    case 'motion':
      return {
        keyframes: [
          { translate: px(base.x, base.y) },
          { translate: px(base.x + spec.x, base.y + spec.y) },
        ],
        options: { ...options, fill: 'backwards' },
      };
    case 'emphasis':
      return {
        keyframes: emphasisFrames(spec, base),
        options: {
          ...options,
          iterations: spec.repeat,
          fill: spec.effect === 'grow' ? 'backwards' : 'none',
        },
      };
  }
}
