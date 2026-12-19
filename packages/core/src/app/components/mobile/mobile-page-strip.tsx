import { ArrowLeft, ArrowRight, Copy, LayoutGrid, Plus, Trash2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { SlideCanvas } from '@/components/slide-canvas';
import { SafePage } from '@/components/slide-error';
import type { ThumbnailActions } from '@/components/thumbnail-rail';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { DesignSystem } from '@/lib/design';
import { SlidePageProvider } from '@/lib/page-context';
import { CANVAS_WIDTH, type Page } from '@/lib/sdk';
import { format, useLocale } from '@/lib/use-locale';
import { prefersReducedMotion } from '@/lib/use-prefers-reduced-motion';
import { cn, pad2 } from '@/lib/utils';

const THUMB_W = 92;
const THUMB_H = (THUMB_W * 9) / 16;

export function MobilePageStrip({
  pages,
  design,
  current,
  onSelect,
  actions,
  onReorder,
  onOverview,
}: {
  pages: Page[];
  design?: DesignSystem;
  current: number;
  onSelect: (index: number) => void;
  actions?: ThumbnailActions;
  onReorder?: (from: number, to: number) => void;
  onOverview: () => void;
}) {
  const t = useLocale();
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const active = scrollerRef.current?.querySelector<HTMLElement>(
      `[data-page-thumb="${current}"]`,
    );
    active?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [current]);

  return (
    <nav
      aria-label={t.mobile.pages}
      data-mobile-page-strip
      className="flex h-[76px] shrink-0 items-center gap-1 border-t border-hairline bg-sidebar"
    >
      <button
        type="button"
        onClick={onOverview}
        aria-label={t.thumbnailRail.overviewAria}
        className="ml-1.5 flex size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-[background-color,scale] duration-100 active:scale-95 active:bg-muted"
      >
        <LayoutGrid className="size-[18px]" />
      </button>
      <div
        ref={scrollerRef}
        className="flex h-full min-w-0 flex-1 snap-x items-center gap-2 overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {pages.map((page, index) => (
          <StripThumb
            // biome-ignore lint/suspicious/noArrayIndexKey: pages are positional; a reorder re-renders the swapped slots.
            key={index}
            page={page}
            index={index}
            total={pages.length}
            active={index === current}
            design={design}
            onSelect={onSelect}
            actions={actions}
            onReorder={onReorder}
          />
        ))}
      </div>
      {actions && (
        <button
          type="button"
          onClick={() => actions.onAdd(current)}
          aria-label={t.thumbnailRail.addPage}
          className="mr-2 ml-0.5 flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background shadow-sm transition-[scale,opacity] duration-100 active:scale-95 active:opacity-90"
        >
          <Plus className="size-5" strokeWidth={2.25} />
        </button>
      )}
    </nav>
  );
}

const StripThumb = memo(function StripThumb({
  page,
  index,
  total,
  active,
  design,
  onSelect,
  actions,
  onReorder,
}: {
  page: Page;
  index: number;
  total: number;
  active: boolean;
  design?: DesignSystem;
  onSelect: (index: number) => void;
  actions?: ThumbnailActions;
  onReorder?: (from: number, to: number) => void;
}) {
  const t = useLocale();
  const ref = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(active);

  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: '0px 240px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen]);

  const button = (
    <button
      ref={ref}
      type="button"
      data-page-thumb={index}
      onClick={() => onSelect(index)}
      aria-label={format(t.thumbnailRail.goToPageAria, { n: index + 1 })}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative shrink-0 snap-center overflow-hidden rounded-[6px] bg-card outline-none transition-[box-shadow,scale] duration-150 [-webkit-touch-callout:none] select-none active:scale-[0.97]',
        active
          ? 'shadow-[0_0_0_2px_var(--brand),0_2px_8px_-2px_oklch(0_0_0/0.25)]'
          : 'shadow-[0_0_0_1px_var(--hairline)]',
      )}
      style={{ width: THUMB_W, height: THUMB_H }}
    >
      {seen && (
        <SlideCanvas
          scale={THUMB_W / CANVAS_WIDTH}
          center={false}
          flat
          freezeMotion
          design={design}
        >
          <SlidePageProvider index={index} total={total}>
            <SafePage page={page} />
          </SlidePageProvider>
        </SlideCanvas>
      )}
      <span
        aria-hidden
        className={cn(
          'absolute bottom-1 left-1 rounded-[4px] px-1 font-mono text-[9.5px] font-semibold leading-[14px] tabular-nums',
          active ? 'bg-brand text-brand-foreground' : 'bg-foreground/70 text-background',
        )}
      >
        {pad2(index + 1)}
      </span>
    </button>
  );

  if (!actions) return button;
  return (
    <ContextMenu>
      <ContextMenuTrigger
        aria-label={format(t.thumbnailRail.pageActionsAria, { n: index + 1 })}
        render={button}
      />
      <ContextMenuContent className="min-w-[200px]">
        <ContextMenuItem className="min-h-10" onClick={() => actions.onAdd(index)}>
          <Plus />
          {t.thumbnailRail.addPage}
        </ContextMenuItem>
        <ContextMenuItem className="min-h-10" onClick={() => actions.onDuplicate(index)}>
          <Copy />
          {t.thumbnailRail.duplicatePage}
        </ContextMenuItem>
        {onReorder && (
          <>
            <ContextMenuItem
              className="min-h-10"
              disabled={index === 0}
              onClick={() => onReorder(index, index - 1)}
            >
              <ArrowLeft />
              {t.mobile.moveEarlier}
            </ContextMenuItem>
            <ContextMenuItem
              className="min-h-10"
              disabled={index >= total - 1}
              onClick={() => onReorder(index, index + 1)}
            >
              <ArrowRight />
              {t.mobile.moveLater}
            </ContextMenuItem>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem
          className="min-h-10"
          variant="destructive"
          disabled={total <= 1}
          onClick={() => actions.onDelete(index)}
        >
          <Trash2 />
          {t.thumbnailRail.deletePage}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});
