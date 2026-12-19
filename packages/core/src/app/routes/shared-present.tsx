import { Link2Off } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { isReloadingForChunkError, tryReloadForChunkError } from '@/lib/chunk-reload';
import { useDocumentTitle } from '@/lib/use-document-title';
import { useLocale } from '@/lib/use-locale';
import { Player } from '../components/player';
import { isDeckWarmed, markDeckWarmed, SlidePreloadLayer } from '../components/slide-preload-layer';
import type { SlideModule } from '../lib/sdk';
import { loadSharedSlide } from '../lib/slides';

const noop = () => {};

export function SharedPresent() {
  const { shareToken = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useLocale();
  const [loaded, setLoaded] = useState<{ slideId: string; slide: SlideModule } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setWarmedTick] = useState(0);

  const warmKey = `share:${shareToken}`;

  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    setError(null);
    if (!shareToken) {
      setError('Invalid share link');
      return;
    }
    loadSharedSlide(shareToken)
      .then(({ slideId, module }) => {
        if (!cancelled) setLoaded({ slideId, slide: module });
      })
      .catch((err) => {
        if (tryReloadForChunkError(err) || isReloadingForChunkError()) return;
        if (!cancelled) setError(String((err as Error)?.message ?? err));
      });
    return () => {
      cancelled = true;
    };
  }, [shareToken]);

  const handleAssetsWarmed = useCallback(() => {
    markDeckWarmed(warmKey);
    setWarmedTick((n) => n + 1);
  }, [warmKey]);

  const slide = loaded?.slide ?? null;
  const slideId = loaded?.slideId ?? '';
  const pages = useMemo(() => slide?.default ?? [], [slide]);
  const pageCount = pages.length;

  useDocumentTitle(slide?.meta?.title);

  const rawIndex = Number(searchParams.get('p') ?? '1') - 1;
  const index = Number.isFinite(rawIndex) ? Math.max(0, Math.min(pageCount - 1, rawIndex)) : 0;

  const goTo = useCallback(
    (i: number) => {
      const clamped = Math.max(0, Math.min(pageCount - 1, i));
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('p', String(clamped + 1));
          return next;
        },
        { replace: true },
      );
    },
    [pageCount, setSearchParams],
  );

  if (error) {
    return (
      <div className="grid min-h-dvh place-items-center bg-black px-6 text-center text-white">
        <div className="flex max-w-sm flex-col items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/70">
            <Link2Off className="size-4" aria-hidden />
          </div>
          <h1 className="font-heading text-lg font-semibold tracking-tight">
            {t.share.unavailableTitle}
          </h1>
          <p className="text-[13px] leading-relaxed text-white/60">
            {t.share.unavailableDescription}
          </p>
        </div>
      </div>
    );
  }

  if (!slide) {
    return (
      <div className="grid min-h-dvh place-items-center bg-black px-8 text-white/60">
        <div className="flex flex-col items-center gap-4">
          <div className="relative h-px w-48 overflow-hidden bg-white/15">
            <span
              aria-hidden
              className="line-loader-bar absolute inset-y-[-0.5px] left-0 w-1/4 bg-white"
            />
          </div>
          <span className="eyebrow text-[11px] text-white/50">{t.slide.loadingEyebrow}</span>
        </div>
      </div>
    );
  }

  if (pageCount === 0) {
    return (
      <div className="grid min-h-dvh place-items-center bg-black px-6 text-center text-white">
        <div className="flex max-w-sm flex-col items-center gap-2">
          <span className="eyebrow text-white/45">{t.slide.emptyEyebrow}</span>
          <h1 className="font-heading text-lg font-semibold tracking-tight">
            {t.slide.nothingToShow}
          </h1>
        </div>
      </div>
    );
  }

  if (!isDeckWarmed(warmKey)) {
    return (
      <div className="grid min-h-dvh place-items-center bg-black px-8 text-white/60">
        <div className="flex flex-col items-center gap-4">
          <div className="relative h-px w-48 overflow-hidden bg-white/15">
            <span
              aria-hidden
              className="line-loader-bar absolute inset-y-[-0.5px] left-0 w-1/4 bg-white"
            />
          </div>
          <span className="eyebrow text-[11px] text-white/50">{t.slide.loadingAssetsEyebrow}</span>
        </div>
        <SlidePreloadLayer
          pages={pages}
          index={index}
          design={slide.design}
          includeCurrent
          onDone={handleAssetsWarmed}
        />
      </div>
    );
  }

  return (
    <Player
      pages={pages}
      design={slide.design}
      transition={slide.transition}
      index={index}
      onIndexChange={goTo}
      onExit={noop}
      allowExit={false}
      controls="visitor"
      slideId={slideId}
      fullscreen={false}
    />
  );
}
