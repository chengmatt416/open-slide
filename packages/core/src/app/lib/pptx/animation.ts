import {
  type AnimationDirection,
  type AnimationSpec,
  EASINGS,
  type EntranceEffect,
  EXIT_OF,
  readAnimatedElements,
} from '../animation/spec';
import { buildTimeline } from '../animation/timeline';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../sdk';
import type { SceneAnimation, SceneAnimationStep } from './scene';

/**
 * The page's `data-animate` timeline, pointed at the nodes each element was
 * drawn as. `owners` holds, per node, the animated element it belongs to.
 */
export function sceneAnimation(frame: Element, owners: (Element | null)[]): SceneAnimation | null {
  const timeline = buildTimeline(readAnimatedElements<Element>(frame));
  if (timeline.entries.length === 0) return null;
  const targets = timeline.targets.map((el) =>
    owners.flatMap((owner, i) => (owner === el ? [i] : [])),
  );
  const steps = timeline.entries.flatMap((entry) => {
    const target = timeline.targets.indexOf(entry.target);
    if (targets[target].length === 0) return [];
    return [{ target, spec: entry.spec, group: entry.group, start: entry.start }];
  });
  return steps.length ? { targets, steps, auto: timeline.auto } : null;
}

/** The shape a target was written as: `sp` shapes also get a build entry. */
export type AnimationTarget = { id: number; sp: boolean };

type Next = () => number;
type Behaviors = (spid: number, next: Next) => string;
type Preset = { id: number; cls: 'entr' | 'exit' | 'emph' | 'path'; subtype: number };

const target = (spid: number) => `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`;
const ms = (n: number) => Math.max(1, Math.round(n));

function setVisibility(spid: number, next: Next, value: string, delay: number) {
  return `<p:set><p:cBhvr><p:cTn id="${next()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${Math.max(0, Math.round(delay))}"/></p:stCondLst></p:cTn>${target(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${value}"/></p:to></p:set>`;
}

function filter(spid: number, next: Next, transition: 'in' | 'out', name: string, dur: number) {
  return `<p:animEffect transition="${transition}" filter="${name}"><p:cBhvr><p:cTn id="${next()}" dur="${ms(dur)}"/>${target(spid)}</p:cBhvr></p:animEffect>`;
}

function value(v: string | number) {
  return typeof v === 'number' ? `<p:fltVal val="${v}"/>` : `<p:strVal val="${v}"/>`;
}

function prop(
  spid: number,
  next: Next,
  attr: string,
  from: string | number,
  to: string | number,
  dur: number,
) {
  return `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${next()}" dur="${ms(dur)}" fill="hold"/>${target(spid)}<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val>${value(from)}</p:val></p:tav><p:tav tm="100000"><p:val>${value(to)}</p:val></p:tav></p:tavLst></p:anim>`;
}

function scale(spid: number, next: Next, by: number, dur: number, autoRev: boolean) {
  const pct = Math.round(by * 100000);
  return `<p:animScale><p:cBhvr><p:cTn id="${next()}" dur="${ms(dur)}" fill="hold"${autoRev ? ' autoRev="1"' : ''}/>${target(spid)}</p:cBhvr><p:by x="${pct}" y="${pct}"/></p:animScale>`;
}

function rotate(spid: number, next: Next, deg: number, dur: number, autoRev = false, delay = 0) {
  const timing = delay ? `<p:stCondLst><p:cond delay="${ms(delay)}"/></p:stCondLst>` : '';
  return `<p:animRot by="${Math.round(deg * 60000)}"><p:cBhvr><p:cTn id="${next()}" dur="${ms(dur)}" fill="hold"${autoRev ? ' autoRev="1"' : ''}>${timing}</p:cTn>${target(spid)}<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`;
}

function motion(spid: number, next: Next, points: [number, number][], dur: number) {
  const path = `M 0 0 ${points.map(([x, y]) => `L ${round4(x)} ${round4(y)}`).join(' ')} E`;
  return `<p:animMotion origin="layout" path="${path}" pathEditMode="relative" ptsTypes="${'A'.repeat(points.length + 1)}"><p:cBhvr><p:cTn id="${next()}" dur="${ms(dur)}" fill="hold"/>${target(spid)}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>`;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

function blink(spid: number, next: Next, dur: number) {
  const frames = ['hidden', 'visible', 'hidden', 'visible']
    .map((v, i) => `<p:tav tm="${i * 25000}"><p:val><p:strVal val="${v}"/></p:val></p:tav>`)
    .join('');
  return `<p:anim calcmode="discrete" valueType="str"><p:cBhvr override="childStyle"><p:cTn id="${next()}" dur="${ms(dur)}"/>${target(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>${frames}</p:tavLst></p:anim>`;
}

type Recipe = {
  preset: number;
  subtype?: (direction: AnimationDirection | undefined) => number;
  filter?: (direction: AnimationDirection | undefined) => string;
  /** Where each property starts for the entrance; it ends at its own value. */
  from?: (direction: AnimationDirection | undefined) => [attr: string, from: string][];
  rotation?: number;
};

const FLY_SUBTYPE: Partial<Record<AnimationDirection, number>> = {
  top: 1,
  right: 2,
  'top-right': 3,
  bottom: 4,
  'bottom-right': 6,
  left: 8,
  'top-left': 9,
  'bottom-left': 12,
};

function offSlide(direction: AnimationDirection = 'bottom'): [string, string][] {
  const from: [string, string][] = [];
  if (direction.includes('left')) from.push(['ppt_x', '0-#ppt_w/2']);
  if (direction.includes('right')) from.push(['ppt_x', '1+#ppt_w/2']);
  if (direction.includes('top')) from.push(['ppt_y', '0-#ppt_h/2']);
  if (direction.includes('bottom')) from.push(['ppt_y', '1+#ppt_h/2']);
  return from;
}

// PowerPoint names a wipe by the edge it travels toward.
const WIPE_FILTER: Partial<Record<AnimationDirection, string>> = {
  left: 'wipe(right)',
  right: 'wipe(left)',
  top: 'wipe(down)',
  bottom: 'wipe(up)',
};
const WIPE_SUBTYPE: Partial<Record<AnimationDirection, number>> = {
  top: 1,
  right: 2,
  bottom: 4,
  left: 8,
};

const sized = (factor: string): [string, string][] => [
  ['ppt_w', `#ppt_w*${factor}`],
  ['ppt_h', `#ppt_h*${factor}`],
];
const fade = () => 'fade';

// The nearest PowerPoint preset for each entrance; exits play them backwards.
const ENTRANCES: Record<EntranceEffect, Recipe> = {
  appear: { preset: 1 },
  fade: { preset: 10, filter: fade },
  'fly-in': {
    preset: 2,
    subtype: (d) => FLY_SUBTYPE[d ?? 'bottom'] ?? 4,
    from: (d) => offSlide(d),
  },
  'float-in': {
    preset: 42,
    filter: fade,
    from: (d) => [['ppt_y', d === 'top' ? '#ppt_y-0.1' : '#ppt_y+0.1']],
  },
  'rise-up': { preset: 37, filter: fade, from: () => [['ppt_y', '#ppt_y+0.2']] },
  wipe: {
    preset: 22,
    subtype: (d) => WIPE_SUBTYPE[d ?? 'left'] ?? 8,
    filter: (d) => WIPE_FILTER[d ?? 'left'] ?? 'wipe(right)',
  },
  split: {
    preset: 16,
    subtype: (d) => (d === 'horizontal' ? 42 : 37),
    filter: (d) => (d === 'horizontal' ? 'barn(outHorizontal)' : 'barn(outVertical)'),
  },
  circle: { preset: 6, subtype: () => 32, filter: () => 'circle(out)' },
  zoom: { preset: 53, filter: fade, from: () => sized('0.3') },
  'grow-turn': { preset: 31, filter: fade, from: () => sized('0'), rotation: -90 },
  swivel: { preset: 19, filter: fade, from: () => [['ppt_w', '0']] },
  flip: { preset: 19, filter: fade, from: () => [['ppt_h', '0']] },
  bounce: { preset: 26, from: () => [['ppt_y', '0-#ppt_h/2']] },
  drop: { preset: 47, filter: fade, from: () => [['ppt_y', '#ppt_y-0.1']] },
  'blur-in': { preset: 10, filter: fade },
  'spin-in': { preset: 49, filter: fade, from: () => sized('0.2'), rotation: -360 },
  dissolve: { preset: 9, filter: () => 'dissolve' },
  burn: { preset: 9, filter: () => 'dissolve' },
  pixelate: { preset: 5, subtype: () => 10, filter: () => 'checkerboard(across)' },
  ripple: { preset: 6, subtype: () => 32, filter: () => 'circle(out)' },
  glitch: { preset: 14, subtype: () => 10, filter: () => 'randombar(horizontal)' },
  melt: { preset: 22, subtype: () => 1, filter: () => 'wipe(down)' },
  lift: { preset: 42, filter: fade, from: () => [['ppt_y', '#ppt_y+0.026']] },
  settle: { preset: 53, filter: fade, from: () => sized('1.06') },
  focus: { preset: 10, filter: fade },
  reveal: {
    preset: 22,
    subtype: (d) => WIPE_SUBTYPE[d ?? 'bottom'] ?? 4,
    filter: (d) => WIPE_FILTER[d ?? 'bottom'] ?? 'wipe(up)',
    from: (d) =>
      d === 'left' || d === 'right'
        ? []
        : [['ppt_y', d === 'top' ? '#ppt_y-0.026' : '#ppt_y+0.026']],
  },
  drift: {
    preset: 42,
    filter: fade,
    from: (d) =>
      d === 'left'
        ? [['ppt_x', '#ppt_x-0.03']]
        : d === 'top'
          ? [['ppt_y', '#ppt_y-0.037']]
          : d === 'bottom'
            ? [['ppt_y', '#ppt_y+0.037']]
            : [['ppt_x', '#ppt_x+0.03']],
  },
  pop: { preset: 53, filter: fade, from: () => sized('0.86') },
};

function entrance(recipe: Recipe, spec: AnimationSpec): Behaviors {
  return (spid, next) => {
    const d = spec.direction;
    const dur = spec.duration;
    const parts = [setVisibility(spid, next, 'visible', 0)];
    if (recipe.filter) parts.push(filter(spid, next, 'in', recipe.filter(d), dur));
    for (const [attr, from] of recipe.from?.(d) ?? []) {
      parts.push(prop(spid, next, attr, from, `#${attr}`, dur));
    }
    if (recipe.rotation) parts.push(prop(spid, next, 'style.rotation', recipe.rotation, 0, dur));
    return parts.join('');
  };
}

function exit(recipe: Recipe, spec: AnimationSpec): Behaviors {
  return (spid, next) => {
    const d = spec.direction;
    const dur = spec.duration;
    const parts: string[] = [];
    if (recipe.filter) parts.push(filter(spid, next, 'out', recipe.filter(d), dur));
    for (const [attr, to] of recipe.from?.(d) ?? []) {
      parts.push(prop(spid, next, attr, `#${attr}`, to, dur));
    }
    if (recipe.rotation) parts.push(prop(spid, next, 'style.rotation', 0, recipe.rotation, dur));
    parts.push(setVisibility(spid, next, 'hidden', dur - 1));
    return parts.join('');
  };
}

function emphasis(spec: AnimationSpec): { preset: number; behaviors: Behaviors } {
  const dur = spec.duration;
  const teeter =
    (deg: number): Behaviors =>
    (spid, next) =>
      rotate(spid, next, deg, dur / 4, true) + rotate(spid, next, -deg, dur / 4, true, dur / 2);
  switch (spec.effect) {
    case 'grow':
      return { preset: 6, behaviors: (s, n) => scale(s, n, spec.scale, dur, false) };
    case 'spin':
      return { preset: 8, behaviors: (s, n) => rotate(s, n, 360, dur) };
    case 'teeter':
      return { preset: 32, behaviors: teeter(5) };
    case 'wobble':
      return { preset: 32, behaviors: teeter(3) };
    case 'shake':
      return {
        preset: 34,
        behaviors: (s, n) =>
          motion(
            s,
            n,
            [-0.007, 0.007, -0.005, 0.005, 0].map((x) => [x, 0]),
            dur,
          ),
      };
    case 'jump':
      return {
        preset: 37,
        behaviors: (s, n) =>
          motion(
            s,
            n,
            [
              [0, -0.033],
              [0, 0],
              [0, -0.011],
              [0, 0],
            ],
            dur,
          ),
      };
    case 'flash':
      return { preset: 35, behaviors: (s, n) => blink(s, n, dur) };
    case 'pulse':
    case 'glow':
      return { preset: 26, behaviors: (s, n) => scale(s, n, 1.08, dur / 2, true) };
    default:
      return { preset: 26, behaviors: (s, n) => scale(s, n, 1.03, dur / 2, true) };
  }
}

function effectFor(spec: AnimationSpec): { preset: Preset; behaviors: Behaviors } {
  const d = spec.direction;
  switch (spec.kind) {
    case 'entrance': {
      const recipe = ENTRANCES[spec.effect as EntranceEffect];
      return {
        preset: { id: recipe.preset, cls: 'entr', subtype: recipe.subtype?.(d) ?? 0 },
        behaviors: entrance(recipe, spec),
      };
    }
    case 'exit': {
      const recipe = ENTRANCES[EXIT_OF[spec.effect as keyof typeof EXIT_OF]];
      return {
        preset: { id: recipe.preset, cls: 'exit', subtype: recipe.subtype?.(d) ?? 0 },
        behaviors: exit(recipe, spec),
      };
    }
    case 'emphasis': {
      const { preset, behaviors } = emphasis(spec);
      return { preset: { id: preset, cls: 'emph', subtype: 0 }, behaviors };
    }
    case 'motion':
      return {
        preset: { id: 0, cls: 'path', subtype: 0 },
        behaviors: (s, n) =>
          motion(s, n, [[spec.x / CANVAS_WIDTH, spec.y / CANVAS_HEIGHT]], spec.duration),
      };
  }
}

function easing(css: string): string {
  if (css === 'linear' || css.startsWith('steps')) return '';
  if (css === 'ease-in' || css === EASINGS.accelerate) return ' accel="100000"';
  if (css === 'ease' || css === 'ease-in-out') return ' accel="50000" decel="50000"';
  return ' decel="100000"';
}

const NODE_TYPE = { click: 'clickEffect', with: 'withEffect', after: 'afterEffect' } as const;

/**
 * `<p:timing>` for a slide: one click per animation group, an "after
 * previous" chain inside it as consecutive time blocks, each effect as the
 * closest PowerPoint preset with its own behaviours.
 */
export function timingXml(animation: SceneAnimation, targets: (AnimationTarget | null)[]): string {
  let counter = 0;
  const next = () => ++counter;
  const root = next();
  const main = next();

  const groups = new Map<number, SceneAnimationStep[]>();
  for (const step of animation.steps) {
    if (!targets[step.target]) continue;
    groups.set(step.group, [...(groups.get(step.group) ?? []), step]);
  }
  if (groups.size === 0) return '';

  const built = new Set<number>();
  const clicks = [...groups].map(([group, steps]) => {
    const clickId = next();
    const blocks: { at: number; steps: SceneAnimationStep[] }[] = [];
    steps.forEach((step, i) => {
      const at = step.start - step.spec.delay;
      if (i === 0 || step.spec.trigger !== 'with') blocks.push({ at, steps: [step] });
      else blocks[blocks.length - 1].steps.push(step);
    });
    const body = blocks
      .map((block) => {
        const blockId = next();
        const effects = block.steps
          .map((step, j) => {
            const spid = (targets[step.target] as AnimationTarget).id;
            const { spec } = step;
            const { preset, behaviors } = effectFor(spec);
            if (preset.cls !== 'path' && targets[step.target]?.sp) built.add(spid);
            const nodeType = j === 0 ? NODE_TYPE[spec.trigger] : 'withEffect';
            const repeat =
              spec.kind === 'emphasis' && spec.repeat > 1
                ? ` repeatCount="${spec.repeat * 1000}"`
                : '';
            const effectId = next();
            return `<p:par><p:cTn id="${effectId}" presetID="${preset.id}" presetClass="${preset.cls}" presetSubtype="${preset.subtype}" fill="hold" grpId="0" nodeType="${nodeType}"${easing(spec.easing)}${repeat}><p:stCondLst><p:cond delay="${Math.round(spec.delay)}"/></p:stCondLst><p:childTnLst>${behaviors(spid, next)}</p:childTnLst></p:cTn></p:par>`;
          })
          .join('');
        return `<p:par><p:cTn id="${blockId}" fill="hold"><p:stCondLst><p:cond delay="${Math.round(block.at)}"/></p:stCondLst><p:childTnLst>${effects}</p:childTnLst></p:cTn></p:par>`;
      })
      .join('');
    const start =
      animation.auto && group === 0
        ? `<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="${main}"/></p:cond>`
        : '<p:cond delay="indefinite"/>';
    return `<p:par><p:cTn id="${clickId}" fill="hold"><p:stCondLst>${start}</p:stCondLst><p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`;
  });

  const slideTarget = '<p:tgtEl><p:sldTgt/></p:tgtEl>';
  const sequence = `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${main}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicks.join('')}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0">${slideTarget}</p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0">${slideTarget}</p:cond></p:nextCondLst></p:seq>`;
  const builds = built.size
    ? `<p:bldLst>${[...built].map((spid) => `<p:bldP spid="${spid}" grpId="0" animBg="1"/>`).join('')}</p:bldLst>`
    : '';
  return `<p:timing><p:tnLst><p:par><p:cTn id="${root}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${sequence}</p:childTnLst></p:cTn></p:par></p:tnLst>${builds}</p:timing>`;
}
