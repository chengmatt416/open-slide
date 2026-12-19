import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PreviewStepHost } from '@/components/preview-step-host';
import { SlideCanvas } from '@/components/slide-canvas';
import { renderDynamicDeck } from '@/lib/dynamic-slide';
import { previewPlan } from '@/lib/motion/preview';
import { SlidePageProvider } from '@/lib/page-context';
import { CANVAS_WIDTH, type SlideDeck } from '@/lib/sdk';
import { prefersReducedMotion } from '@/lib/use-prefers-reduced-motion';
import { cn } from '@/lib/utils';

function stillDeck(deck: SlideDeck): SlideDeck {
  return { ...deck, pages: deck.pages.map(({ animations: _, ...page }) => page) };
}

export function useStillModule(deck: SlideDeck) {
  return useMemo(() => renderDynamicDeck(stillDeck(deck)), [deck]);
}

/**
 * One page of a composed deck at any size. Bumping `play` runs the page's
 * planned motion once on the rendered copy, clicks included.
 */
export const PagePreview = memo(function PagePreview({
  deck,
  index,
  play = 0,
  onPlayed,
  className,
}: {
  deck: SlideDeck;
  index: number;
  play?: number;
  onPlayed?: () => void;
  className?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const mod = useStillModule(deck);
  const Page = mod.default[index];
  const animations = deck.pages[index]?.animations;
  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setScale(box.getBoundingClientRect().width / CANVAS_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!play || !stage || !scale) return;
    if (!animations || prefersReducedMotion()) {
      onPlayedRef.current?.();
      return;
    }
    const entries = Object.entries(animations).map(([column, value]) => ({
      loc: `${index + 1}:${column}`,
      value,
    }));
    return previewPlan(stage, entries, () => onPlayedRef.current?.());
  }, [play, animations, index, scale]);

  return (
    <div
      ref={boxRef}
      className={cn('relative aspect-video w-full overflow-hidden', className)}
      style={{ background: deck.design?.palette?.bg }}
    >
      {scale > 0 && Page && (
        <SlideCanvas scale={scale} center={false} flat freezeMotion={!play} design={mod.design}>
          <div ref={stageRef} className="h-full w-full">
            <SlidePageProvider index={index} total={deck.pages.length}>
              <PreviewStepHost revealed={Number.POSITIVE_INFINITY}>
                <Page />
              </PreviewStepHost>
            </SlidePageProvider>
          </div>
        </SlideCanvas>
      )}
    </div>
  );
});
