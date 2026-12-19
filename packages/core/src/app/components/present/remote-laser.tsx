import { useEffect, useRef } from 'react';
import type { LaserPoint } from '@/lib/live-room';

type Listener = (point: LaserPoint | null) => void;

export function createLaserBus() {
  const listeners = new Set<Listener>();
  return {
    emit(point: LaserPoint | null) {
      for (const listener of listeners) listener(point);
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type LaserBus = ReturnType<typeof createLaserBus>;

const HIDE_AFTER_MS = 1500;
const TRANSITION = 'transform 60ms linear, opacity 150ms ease-out';

/**
 * A red dot driven by normalized (0–1) points over `target`, or over its
 * parent when no target is given. Positions are written straight to the
 * element so a 20 Hz stream never re-renders React.
 */
export function RemoteLaser({
  bus,
  target,
}: {
  bus: LaserBus;
  target?: () => Element | null | undefined;
}) {
  const dotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = bus.subscribe((point) => {
      const dot = dotRef.current;
      const parent = dot?.parentElement;
      if (!dot || !parent) return;
      clearTimeout(timer);
      if (!point) {
        dot.style.opacity = '0';
        return;
      }
      const box = (target?.() ?? parent).getBoundingClientRect();
      const origin = parent.getBoundingClientRect();
      const size = Math.max(14, Math.round(box.width / 64));
      const x = box.left - origin.left + point.x * box.width - size / 2;
      const y = box.top - origin.top + point.y * box.height - size / 2;
      const appearing = dot.style.opacity !== '1';
      if (appearing) dot.style.transition = 'none';
      dot.style.width = dot.style.height = `${size}px`;
      dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (appearing) {
        void dot.offsetWidth;
        dot.style.transition = TRANSITION;
        dot.style.opacity = '1';
      }
      timer = setTimeout(() => {
        dot.style.opacity = '0';
      }, HIDE_AFTER_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [bus, target]);

  return (
    <div
      ref={dotRef}
      data-remote-laser
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 z-[60] rounded-full opacity-0"
      style={{
        willChange: 'transform',
        transition: TRANSITION,
        background: 'radial-gradient(circle, oklch(0.66 0.24 28 / 0.95) 30%, transparent 70%)',
        boxShadow: '0 0 18px 4px oklch(0.66 0.24 28 / 0.55)',
      }}
    />
  );
}
