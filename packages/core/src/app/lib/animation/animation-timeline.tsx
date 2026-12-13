import { useLayoutEffect, useRef } from 'react';
import type { StepController, StepHostContextValue } from '../step-context';
import { usePrefersReducedMotion } from '../use-prefers-reduced-motion';
import { motionFor, type Offscreen } from './keyframes';
import { parseAnimations } from './spec';
import {
  applyEntry,
  buildTimeline,
  clickCount,
  settledGroups,
  stateAt,
  type TargetState,
  type Timeline,
} from './timeline';

const ATTR = 'data-animate';
const OFFSCREEN_MARGIN = 40;

function paint(el: HTMLElement, state: TargetState) {
  el.style.visibility = state.visible ? '' : 'hidden';
  el.style.translate = state.x || state.y ? `${state.x}px ${state.y}px` : '';
  el.style.scale = state.scale === 1 ? '' : `${state.scale}`;
}

function unpaint(el: HTMLElement) {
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

class PageAnimator {
  timeline: Timeline<HTMLElement> = buildTimeline<HTMLElement>([]);
  revealed = 0;
  private running = new Set<Animation>();
  private sources: string[] = [];
  private elements: HTMLElement[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly reduceMotion: boolean,
  ) {}

  /** Re-reads the page's animations; true when anything changed. */
  scan(): boolean {
    const elements = [...this.root.querySelectorAll<HTMLElement>(`[${ATTR}]`)];
    const sources = elements.map((el) => el.getAttribute(ATTR) ?? '');
    const same =
      elements.length === this.elements.length &&
      elements.every((el, i) => el === this.elements[i] && sources[i] === this.sources[i]);
    if (same) return false;
    for (const el of this.elements) if (!elements.includes(el)) unpaint(el);
    this.elements = elements;
    this.sources = sources;
    this.timeline = buildTimeline(
      elements.map((target, i) => ({ target, specs: parseAnimations(sources[i]) })),
    );
    for (const el of elements) if (!this.timeline.targets.includes(el)) unpaint(el);
    return true;
  }

  get clicks() {
    return clickCount(this.timeline);
  }

  settle(played: number) {
    this.stop();
    for (const [el, state] of stateAt(this.timeline, played)) paint(el, state);
  }

  settleRevealed(revealed: number) {
    this.revealed = Math.max(0, Math.min(this.clicks, revealed));
    this.settle(settledGroups(this.timeline, this.revealed));
  }

  play(group: number) {
    this.settle(group);
    if (this.reduceMotion || group >= this.timeline.groups) {
      this.settle(Math.min(group + 1, this.timeline.groups));
      return;
    }
    const states = stateAt(this.timeline, group);
    for (const entry of this.timeline.entries) {
      if (entry.group !== group) continue;
      const el = entry.target;
      const state = states.get(el) as TargetState;
      const base = { ...state };
      applyEntry(state, entry.spec);
      const after = { ...state };
      if (entry.spec.kind !== 'exit') paint(el, after);
      if (typeof el.animate !== 'function') {
        paint(el, after);
        continue;
      }
      const { keyframes, options } = motionFor(
        entry.spec,
        base,
        offscreen(this.root, el),
        entry.start,
      );
      const animation = el.animate(keyframes, options);
      this.running.add(animation);
      animation.finished
        .then(() => {
          if (!this.running.delete(animation)) return;
          if (entry.spec.kind === 'exit') {
            paint(el, after);
            animation.cancel();
          }
        })
        .catch(() => {});
    }
  }

  /** Plays the next click; false when every click has played. */
  advance(): boolean {
    if (this.revealed >= this.clicks) return false;
    this.revealed++;
    this.play(settledGroups(this.timeline, this.revealed) - 1);
    return true;
  }

  retreat(): boolean {
    if (this.revealed <= 0) return false;
    this.settleRevealed(this.revealed - 1);
    return true;
  }

  /** Plays the groups that start on their own when the page opens. */
  enter() {
    if (this.timeline.auto && this.revealed === 0) this.play(0);
  }

  stop() {
    const running = [...this.running];
    this.running.clear();
    for (const animation of running) animation.cancel();
  }

  dispose() {
    this.stop();
    for (const el of this.elements) unpaint(el);
  }
}

/**
 * Drives the `data-animate` elements of one page through its step host, after
 * any <Steps> on the page. Pages without animations register nothing.
 */
export function AnimationTimeline({ host }: { host: StepHostContextValue }) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const reduceMotion = usePrefersReducedMotion();
  const hostRef = useRef(host);
  hostRef.current = host;

  // The entry direction is read once per mount; later host changes arrive
  // through hostRef.
  useLayoutEffect(() => {
    const root = anchorRef.current?.parentElement;
    if (!root) return;
    const animator = new PageAnimator(root, reduceMotion);
    const id = {};
    let unregister: (() => void) | null = null;

    const controller: StepController = {
      advance: () => {
        const moved = animator.advance();
        if (moved) hostRef.current.reportRevealed(id, animator.revealed);
        return moved;
      },
      retreat: () => {
        const moved = animator.retreat();
        if (moved) hostRef.current.reportRevealed(id, animator.revealed);
        return moved;
      },
    };

    const register = (revealed: number) => {
      unregister?.();
      unregister = null;
      animator.settleRevealed(revealed);
      if (animator.timeline.entries.length === 0) return;
      unregister = hostRef.current.register({
        id,
        stepCount: animator.clicks,
        initialRevealed: animator.revealed,
        controller,
        setRevealed: (n) => animator.settleRevealed(n),
      });
    };

    animator.scan();
    const { controlled, entryDirection, isActivePage } = hostRef.current;
    const forward = controlled || entryDirection === 'forward';
    register(forward ? 0 : animator.clicks);
    if (forward && !controlled && isActivePage) animator.enter();

    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (animator.scan()) register(animator.revealed);
      });
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [ATTR],
    });

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      unregister?.();
      animator.dispose();
    };
  }, [reduceMotion]);

  return <span ref={anchorRef} hidden data-osd-animation-anchor />;
}
