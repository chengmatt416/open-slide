import { prepareGpu } from '../animation/gpu';
import { gpuTargets, paint, playGroup } from '../animation/play';
import { type AnimationSpec, parseAnimations } from '../animation/spec';
import { buildTimeline, stateAt } from '../animation/timeline';
import type { MotionEntry } from './styles';

const CLICK_PAUSE_MS = 420;
const HOLD_MS = 700;

/**
 * Plays planned motion on elements as they are drawn, clicks included,
 * without touching the source; they are put back when it ends or is stopped.
 */
export function previewPlan(
  root: HTMLElement,
  entries: MotionEntry[],
  onDone?: () => void,
  attr = 'data-slide-loc',
): () => void {
  const items: { target: HTMLElement; specs: AnimationSpec[] }[] = [];
  for (const { loc, value } of entries) {
    if (!value) continue;
    const specs = parseAnimations(value);
    const copies = root.querySelectorAll<HTMLElement>(`[${attr}="${CSS.escape(loc)}"]`);
    copies.forEach((target, nth) => {
      items.push({
        target,
        specs: specs.map((spec) =>
          spec.stagger ? { ...spec, delay: spec.delay + spec.stagger * nth } : spec,
        ),
      });
    });
  }
  const timeline = buildTimeline(items);
  const saved = new Map(
    timeline.targets.map((el) => [el, [el.style.visibility, el.style.translate, el.style.scale]]),
  );
  const running = new Set<Animation>();
  const timers: ReturnType<typeof setTimeout>[] = [];
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const timer of timers) clearTimeout(timer);
    for (const animation of running) animation.cancel();
    running.clear();
    for (const [el, [visibility, translate, scale]] of saved) {
      el.style.visibility = visibility;
      el.style.translate = translate;
      el.style.scale = scale;
    }
    onDone?.();
  };
  if (timeline.entries.length === 0) {
    queueMicrotask(stop);
    return stop;
  }
  for (const [el, state] of stateAt(timeline, 0)) paint(el, state);
  void prepareGpu(gpuTargets(timeline)).then(() => {
    if (stopped) return;
    let at = 0;
    for (let group = 0; group < timeline.groups; group++) {
      const end = Math.max(
        0,
        ...timeline.entries.filter((e) => e.group === group).map((e) => e.end),
      );
      timers.push(
        setTimeout(() => {
          if (!stopped) playGroup(root, timeline, group, running);
        }, at),
      );
      at += end + CLICK_PAUSE_MS;
    }
    timers.push(setTimeout(stop, at - CLICK_PAUSE_MS + HOLD_MS));
  });
  return stop;
}
