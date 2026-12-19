import { Copy, PencilLine, Trash2 } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useInspector } from '@/components/inspector/inspector-provider';
import { isEditableTextContainer } from '@/lib/inspector/pick-target';
import { beginTouchTextEdit } from '@/lib/inspector/touch-edit';
import { useLocale } from '@/lib/use-locale';
import { prefersReducedMotion } from '@/lib/use-prefers-reduced-motion';
import { cn } from '@/lib/utils';

type Box = { left: number; top: number; right: number; bottom: number };

const GAP_BELOW = 16;
// Clears the rotate handle, which sits above the selection frame.
const GAP_ABOVE = 52;
const EDGE = 8;

// Object actions float beside the selection, iOS edit-menu style, while
// formatting lives in the bar at the bottom.
export function SelectionCallout({ structural }: { structural: boolean }) {
  const {
    selection,
    selected,
    inlineEdit,
    removeElements,
    structure,
    startInlineEdit,
    opsVersion,
    committing,
  } = useInspector();
  const t = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [pressing, setPressing] = useState(false);

  useLayoutEffect(() => {
    void opsVersion;
    const host = ref.current?.parentElement;
    if (!host || !selection.length) {
      setBox(null);
      return;
    }
    let raf = 0;
    const stopAt = performance.now() + 420;
    const measure = () => {
      const origin = host.getBoundingClientRect();
      const rects = selection
        .filter((target) => target.anchor.isConnected)
        .map((target) => target.anchor.getBoundingClientRect());
      if (!rects.length) {
        setBox(null);
        return;
      }
      const next = {
        left: Math.min(...rects.map((r) => r.left)) - origin.left,
        top: Math.min(...rects.map((r) => r.top)) - origin.top,
        right: Math.max(...rects.map((r) => r.right)) - origin.left,
        bottom: Math.max(...rects.map((r) => r.bottom)) - origin.top,
      };
      setBox((previous) =>
        previous &&
        Math.abs(previous.left - next.left) < 0.5 &&
        Math.abs(previous.top - next.top) < 0.5 &&
        Math.abs(previous.right - next.right) < 0.5 &&
        Math.abs(previous.bottom - next.bottom) < 0.5
          ? previous
          : next,
      );
    };
    const track = () => {
      measure();
      if (performance.now() < stopAt) raf = requestAnimationFrame(track);
    };
    track();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [selection, opsVersion]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = { width: el.offsetWidth, height: el.offsetHeight };
    setSize((previous) =>
      previous?.width === next.width && previous.height === next.height ? previous : next,
    );
  });

  useEffect(() => {
    const press = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (ref.current?.contains(event.target)) return;
      if (event.target.closest('[data-inspector-root]')) setPressing(true);
    };
    const release = () => setPressing(false);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);

  const textTarget =
    selection.length === 1 && selected && isEditableTextContainer(selected.anchor)
      ? selected
      : null;
  const actions: { key: string; node: ReactNode }[] = [];
  if (textTarget)
    actions.push({
      key: 'edit',
      node: (
        <CalloutButton
          label={t.mobile.editText}
          icon={<PencilLine className="size-[15px]" />}
          onClick={() => beginTouchTextEdit(startInlineEdit, textTarget)}
        />
      ),
    });
  if (structural) {
    actions.push(
      {
        key: 'duplicate',
        node: (
          <CalloutButton
            label={t.inspector.duplicate}
            icon={<Copy className="size-[15px]" />}
            onClick={() => void structure.duplicate(selection)}
          />
        ),
      },
      {
        key: 'delete',
        node: (
          <CalloutButton
            label={t.inspector.deleteElement}
            icon={<Trash2 className="size-[15px]" />}
            destructive
            onClick={() => removeElements(selection)}
          />
        ),
      },
    );
  }

  const visible = !!box && !!actions.length && !inlineEdit && !pressing && !committing;
  let left = 0;
  let top = 0;
  const host = ref.current?.parentElement;
  if (box && size && host) {
    const width = host.clientWidth;
    const height = host.clientHeight;
    left = Math.min(
      Math.max((box.left + box.right) / 2 - size.width / 2, EDGE),
      width - size.width - EDGE,
    );
    const below = box.bottom + GAP_BELOW;
    const above = box.top - GAP_ABOVE - size.height;
    top =
      below + size.height <= height - EDGE
        ? below
        : above >= EDGE
          ? above
          : Math.min(Math.max(box.top + EDGE, EDGE), height - size.height - EDGE);
  }

  return (
    <div
      ref={ref}
      data-inspector-ui
      data-mobile-callout
      role="toolbar"
      aria-label={t.mobile.selectionActions}
      aria-hidden={!visible}
      inert={!visible}
      className={cn(
        'absolute z-40 flex items-center overflow-hidden rounded-full bg-foreground/92 text-background shadow-floating backdrop-blur-md',
        visible && size ? 'opacity-100' : 'pointer-events-none opacity-0',
        !prefersReducedMotion() && 'transition-opacity duration-150',
      )}
      style={{ left, top }}
    >
      {actions.map(({ key, node }, index) => (
        <div key={key} className="flex items-center">
          {index > 0 && <span aria-hidden className="h-5 w-px bg-background/20" />}
          {node}
        </div>
      ))}
    </div>
  );
}

function CalloutButton({
  label,
  icon,
  destructive = false,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  destructive?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex h-10 items-center gap-1.5 px-3.5 text-[13.5px] font-medium transition-colors duration-100 active:bg-background/15',
        destructive && 'text-[oklch(0.78_0.15_25)]',
      )}
    >
      {icon}
      {label}
    </button>
  );
}

type Swipe = {
  id: number;
  x: number;
  y: number;
  t: number;
  lastX: number;
  lastY: number;
  locked: boolean | null;
};

// A horizontal swipe on empty canvas turns the page, with the slide following
// the finger so the gesture reads before it commits.
export function useStageSwipe(
  ref: RefObject<HTMLElement | null>,
  {
    enabled,
    canPrev,
    canNext,
    onPrev,
    onNext,
  }: {
    enabled: boolean;
    canPrev: boolean;
    canNext: boolean;
    onPrev: () => void;
    onNext: () => void;
  },
) {
  const latest = useRef({ canPrev, canNext, onPrev, onNext });
  latest.current = { canPrev, canNext, onPrev, onNext };

  useEffect(() => {
    if (!enabled) return;
    let swipe: Swipe | null = null;
    const stage = () => ref.current?.querySelector<HTMLElement>('[data-mobile-stage]') ?? null;
    const reset = (animate: boolean) => {
      const el = stage();
      if (!el) return;
      el.style.transition =
        animate && !prefersReducedMotion() ? 'transform 220ms var(--ease-swift)' : '';
      el.style.transform = '';
    };
    // Listens on the window, which a press that lands on an element never
    // reaches: the canvas overlay claims those for dragging.
    const begin = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      if (!(event.target instanceof Node) || !ref.current?.contains(event.target)) return;
      swipe = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        t: event.timeStamp,
        lastX: event.clientX,
        lastY: event.clientY,
        locked: null,
      };
    };
    const track = (event: PointerEvent) => {
      if (!swipe || event.pointerId !== swipe.id) return;
      swipe.lastX = event.clientX;
      swipe.lastY = event.clientY;
      const dx = event.clientX - swipe.x;
      const dy = event.clientY - swipe.y;
      if (swipe.locked === null && Math.hypot(dx, dy) > 8)
        swipe.locked = Math.abs(dx) > Math.abs(dy) * 1.2;
      if (!swipe.locked) return;
      const { canPrev: prev, canNext: next } = latest.current;
      const blocked = (dx > 0 && !prev) || (dx < 0 && !next);
      const el = stage();
      if (!el) return;
      el.style.transition = '';
      el.style.transform = `translateX(${dx * (blocked ? 0.18 : 0.42)}px)`;
    };
    const finish = (event: PointerEvent) => {
      if (!swipe || event.pointerId !== swipe.id) return;
      const dx = swipe.lastX - swipe.x;
      const dy = swipe.lastY - swipe.y;
      const fast = Math.abs(dx) / Math.max(1, event.timeStamp - swipe.t) > 0.45;
      const swiped = swipe.locked && Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > 72 || fast);
      swipe = null;
      const { canPrev: prev, canNext: next, onPrev: goPrev, onNext: goNext } = latest.current;
      if (swiped && dx < 0 && next) {
        reset(false);
        goNext();
      } else if (swiped && dx > 0 && prev) {
        reset(false);
        goPrev();
      } else reset(true);
    };
    const abort = () => {
      swipe = null;
      reset(true);
    };
    window.addEventListener('pointerdown', begin);
    window.addEventListener('pointermove', track);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', abort);
    return () => {
      window.removeEventListener('pointerdown', begin);
      window.removeEventListener('pointermove', track);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', abort);
      reset(false);
    };
  }, [ref, enabled]);
}
