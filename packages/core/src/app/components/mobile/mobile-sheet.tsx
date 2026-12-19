import { type ReactNode, useEffect, useRef, useState } from 'react';
import { PANEL_TRANSITION_MS, usePanelMount } from '@/components/panel/panel-shell';
import { useLocale } from '@/lib/use-locale';
import { prefersReducedMotion } from '@/lib/use-prefers-reduced-motion';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'open-slide:mobile-sheet-height';
const SNAPS = [0.34, 0.5, 0.78];
const MIN = 0.14;
const MAX = 0.88;
const DISMISS_BELOW = 0.24;

function readStored(): number {
  try {
    const value = Number(window.localStorage.getItem(STORAGE_KEY));
    if (SNAPS.includes(value)) return value;
  } catch {}
  return SNAPS[1];
}

function nearestSnap(ratio: number, velocity: number): number {
  // A flick carries the sheet one stop in its direction even when the finger
  // lifts closer to the stop it left.
  if (Math.abs(velocity) > 0.9) {
    const ordered = velocity > 0 ? SNAPS : [...SNAPS].reverse();
    return ordered.find((snap) => (velocity > 0 ? snap > ratio : snap < ratio)) ?? ratio;
  }
  return SNAPS.reduce((best, snap) =>
    Math.abs(snap - ratio) < Math.abs(best - ratio) ? snap : best,
  );
}

export function MobileSheet({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useLocale();
  const [ratio, setRatio] = useState(readStored);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const dragRef = useRef<{
    id: number;
    startY: number;
    startRatio: number;
    lastY: number;
    lastT: number;
    velocity: number;
  } | null>(null);
  const { mounted, animVisible } = usePanelMount(open);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(ratio));
    } catch {}
  }, [ratio]);

  if (!mounted) return null;

  const height = animVisible ? (dragRatio ?? ratio) : 0;
  const settle = (next: number | null) => {
    setDragRatio(null);
    if (next === null) onClose();
    else setRatio(next);
  };

  return (
    <section
      data-mobile-sheet
      aria-label={label}
      inert={!open}
      className="relative flex shrink-0 flex-col overflow-hidden rounded-t-[14px] border-t border-hairline bg-sidebar shadow-[0_-8px_24px_-16px_oklch(0_0_0/0.25)]"
      style={{
        height: `${height * 100}dvh`,
        transition:
          dragRatio !== null || prefersReducedMotion()
            ? 'none'
            : `height ${PANEL_TRANSITION_MS}ms var(--ease-swift)`,
      }}
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label={t.mobile.resizePanel}
        aria-orientation="vertical"
        aria-valuemin={Math.round(MIN * 100)}
        aria-valuemax={Math.round(MAX * 100)}
        aria-valuenow={Math.round((dragRatio ?? ratio) * 100)}
        className="flex h-6 shrink-0 cursor-row-resize touch-none select-none items-center justify-center outline-none focus-visible:bg-muted/60"
        onPointerDown={(event) => {
          if (!event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = {
            id: event.pointerId,
            startY: event.clientY,
            startRatio: ratio,
            lastY: event.clientY,
            lastT: event.timeStamp,
            velocity: 0,
          };
          setDragRatio(ratio);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.id !== event.pointerId) return;
          const viewport = window.innerHeight || 1;
          const dt = Math.max(1, event.timeStamp - drag.lastT);
          drag.velocity = ((drag.lastY - event.clientY) / viewport / dt) * 1000;
          drag.lastY = event.clientY;
          drag.lastT = event.timeStamp;
          const next = drag.startRatio + (drag.startY - event.clientY) / viewport;
          setDragRatio(Math.min(MAX, Math.max(MIN * 0.5, next)));
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.id !== event.pointerId) return;
          dragRef.current = null;
          const current = dragRatio ?? ratio;
          if (current < DISMISS_BELOW || (drag.velocity < -1.4 && current < SNAPS[1])) settle(null);
          else settle(nearestSnap(current, drag.velocity));
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragRatio(null);
        }}
        onKeyDown={(event) => {
          const index = SNAPS.indexOf(ratio);
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setRatio(SNAPS[Math.min(SNAPS.length - 1, index + 1)] ?? ratio);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (index <= 0) onClose();
            else setRatio(SNAPS[index - 1]);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <span aria-hidden className="h-[5px] w-9 rounded-full bg-foreground/20" />
      </div>
      <div className={cn('min-h-0 flex-1 overscroll-contain', !open && 'pointer-events-none')}>
        {children}
      </div>
    </section>
  );
}
