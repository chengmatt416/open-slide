import config from 'virtual:open-slide/config';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isReloadingForChunkError, tryReloadForChunkError } from './chunk-reload';
import { evaluateCompiledSlide } from './compiled-slide';
import type { SlideDeck, SlideModule } from './sdk';
import { describeLoadError, type SlideErrorInfo } from './slide-errors';
import { loadSlide, resolveDeckModule, slideChangeIncludes } from './slides';

export function useSlideModule(slideId: string) {
  const [slide, setSlide] = useState<SlideModule | null>(null);
  const [error, setError] = useState<SlideErrorInfo | null>(null);
  const loadSeqRef = useRef(0);

  const reload = useCallback(
    (reset: boolean) => {
      const seq = ++loadSeqRef.current;
      const startedAt = Date.now();
      // A failed hot reload keeps the previous module so the deck stays on
      // screen; `error` alongside a non-null `slide` means that module is stale.
      if (reset) {
        setSlide(null);
        setError(null);
      }
      loadSlide(slideId)
        .then((mod) => {
          if (seq !== loadSeqRef.current) return;
          setSlide(mod);
          setError(null);
        })
        .catch(async (e) => {
          if (tryReloadForChunkError(e) || isReloadingForChunkError()) return;
          const info = await describeLoadError(
            e,
            startedAt,
            `${config.slidesDir ?? 'slides'}/${slideId}`,
          );
          if (seq === loadSeqRef.current) setError(info);
        });
    },
    [slideId],
  );

  useEffect(() => {
    reload(true);
  }, [reload]);

  useEffect(()=>{
    const update=(event:Event)=>{
      const deck=(event as CustomEvent<SlideDeck>).detail;
      if(deck.id!==slideId)return;
      if(deck.renderMode!=='compiled'){
        const seq=++loadSeqRef.current;
        void resolveDeckModule(deck).then(next=>{
          if(seq!==loadSeqRef.current)return;
          setSlide(next);
          setError(null);
        },()=>reload(false));
        return;
      }
      try{
        const next=evaluateCompiledSlide(deck);
        ++loadSeqRef.current;
        setSlide(next);
        setError(null);
      }catch{
        reload(false);
      }
    };
    window.addEventListener('open-slide:compiled-update',update);
    return ()=>window.removeEventListener('open-slide:compiled-update',update);
  },[slideId,reload]);

  useEffect(() => {
    if (!import.meta.hot) return;
    let cancelled = false;
    const handler = (data: unknown) => {
      if (slideChangeIncludes(data, slideId)) {
        queueMicrotask(() => {
          if (!cancelled) reload(false);
        });
      }
    };
    import.meta.hot.on('open-slide:slide-changed', handler);
    return () => {
      cancelled = true;
      import.meta.hot?.off('open-slide:slide-changed', handler);
    };
  }, [slideId, reload]);

  return { slide, error };
}
