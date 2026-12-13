import { motionFor, type Offscreen } from './keyframes';
import type { AnimationSpec } from './spec';
import { applyEntry, buildTimeline, stateAt, type TargetState, type Timeline } from './timeline';

const OFFSCREEN_MARGIN = 40;

export function paint(el: HTMLElement, state: TargetState) {
  el.style.visibility = state.visible ? '' : 'hidden';
  el.style.translate = state.x || state.y ? `${state.x}px ${state.y}px` : '';
  el.style.scale = state.scale === 1 ? '' : `${state.scale}`;
}

export function unpaint(el: HTMLElement) {
  el.style.visibility = '';
  el.style.translate = '';
  el.style.scale = '';
}

function offscreen(root: HTMLElement, el: HTMLElement): Offscreen {
  const page = root.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  const ratio = root.offsetWidth ? page.width / root.offsetWidth : 1;
  const local = (n: number) => n / (ratio || 1) + OFFSCREEN_MARGIN;
  return {
    left: local(box.right - page.left),
    right: local(page.right - box.left),
    top: local(box.bottom - page.top),
    bottom: local(page.bottom - box.top),
  };
}

/**
 * Starts one group of the timeline from where the earlier groups left every
 * element. Animations are added to `running`, which a caller cancels to skip.
 */
export function playGroup(
  root: HTMLElement,
  timeline: Timeline<HTMLElement>,
  group: number,
  running: Set<Animation>,
) {
  const states = stateAt(timeline, group);
  for (const [el, state] of states) paint(el, state);
  for (const entry of timeline.entries) {
    if (entry.group !== group) continue;
    const el = entry.target;
    const state = states.get(el) as TargetState;
    const base = { ...state };
    applyEntry(state, entry.spec);
    const after = { ...state };
    if (entry.spec.kind !== 'exit' || typeof el.animate !== 'function') paint(el, after);
    if (typeof el.animate !== 'function') continue;
    const { keyframes, options } = motionFor(entry.spec, base, offscreen(root, el), entry.start);
    const animation = el.animate(keyframes, options);
    running.add(animation);
    animation.finished
      .then(() => {
        if (!running.delete(animation)) return;
        if (entry.spec.kind === 'exit') {
          paint(el, after);
          animation.cancel();
        }
      })
      .catch(() => {});
  }
}

const PREVIEW_HOLD_MS = 400;

/**
 * Plays an element's animations one after another, then puts it back the way
 * it was. Returns a function that stops the preview early.
 */
export function previewAnimations(
  root: HTMLElement,
  el: HTMLElement,
  specs: AnimationSpec[],
  onDone?: () => void,
): () => void {
  const saved = [el.style.visibility, el.style.translate, el.style.scale] as const;
  const timeline = buildTimeline([
    { target: el, specs: specs.map((spec) => ({ ...spec, trigger: 'after' as const })) },
  ]);
  const running = new Set<Animation>();
  playGroup(root, timeline, 0, running);
  const end = Math.max(0, ...timeline.entries.map((entry) => entry.end));
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    for (const animation of running) animation.cancel();
    running.clear();
    [el.style.visibility, el.style.translate, el.style.scale] = saved;
    onDone?.();
  };
  const timer = setTimeout(stop, end + PREVIEW_HOLD_MS);
  return stop;
}
