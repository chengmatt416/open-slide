import type { AnimationSpec } from './spec';

export type TimelineEntry<T> = {
  target: T;
  spec: AnimationSpec;
  group: number;
  /** Milliseconds from the group's start, delay included. */
  start: number;
  end: number;
};

export type Timeline<T> = {
  entries: TimelineEntry<T>[];
  /** Groups in play order. The first plays on its own when it begins with `with`/`after`. */
  groups: number;
  auto: boolean;
  targets: T[];
};

export type TargetState = { visible: boolean; x: number; y: number; scale: number };

/**
 * Orders every animation on a page the way PowerPoint's animation pane does:
 * by explicit `order`, then document order. A `click` starts a new group,
 * `with` starts alongside the previous animation and `after` when it ends.
 */
export function buildTimeline<T>(items: { target: T; specs: AnimationSpec[] }[]): Timeline<T> {
  const flat = items.flatMap(({ target, specs }) => specs.map((spec) => ({ target, spec })));
  const sorted = flat
    .map((item, seq) => ({ ...item, seq, order: item.spec.order ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.order - b.order || a.seq - b.seq);

  const entries: TimelineEntry<T>[] = [];
  let group = -1;
  let auto = false;
  let base = 0;
  let previous: TimelineEntry<T> | undefined;
  for (const { target, spec } of sorted) {
    if (spec.trigger === 'click' || group < 0) {
      if (group < 0 && spec.trigger !== 'click') auto = true;
      group++;
      base = 0;
      previous = undefined;
    }
    if (spec.trigger === 'after' && previous) base = previous.end;
    const start = base + spec.delay;
    const runs = spec.kind === 'emphasis' ? spec.repeat : 1;
    const entry = { target, spec, group, start, end: start + spec.duration * runs };
    entries.push(entry);
    previous = entry;
  }

  const targets = [...new Set(flat.map((item) => item.target))];
  return { entries, groups: group + 1, auto, targets };
}

export const clickCount = (timeline: Timeline<unknown>) =>
  timeline.groups - (timeline.auto ? 1 : 0);

/** Groups already played once `revealed` clicks have happened and the page has settled. */
export const settledGroups = (timeline: Timeline<unknown>, revealed: number) =>
  Math.min(timeline.groups, revealed + (timeline.auto ? 1 : 0));

/** Where each target rests after the first `played` groups. */
export function stateAt<T>(timeline: Timeline<T>, played: number): Map<T, TargetState> {
  const states = new Map<T, TargetState>();
  for (const entry of timeline.entries) {
    if (!states.has(entry.target))
      states.set(entry.target, {
        visible: entry.spec.kind !== 'entrance',
        x: 0,
        y: 0,
        scale: 1,
      });
  }
  for (const entry of timeline.entries) {
    if (entry.group >= played) break;
    applyEntry(states.get(entry.target) as TargetState, entry.spec);
  }
  return states;
}

export function applyEntry(state: TargetState, spec: AnimationSpec) {
  if (spec.kind === 'entrance') state.visible = true;
  else if (spec.kind === 'exit') state.visible = false;
  else if (spec.effect === 'move') {
    state.x += spec.x;
    state.y += spec.y;
  } else if (spec.effect === 'grow') state.scale *= spec.scale;
}
