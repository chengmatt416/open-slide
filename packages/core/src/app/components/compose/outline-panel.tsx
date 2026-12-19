import { Check, ListTree, Loader2, TriangleAlert, X } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { PanelShell } from '@/components/panel/panel-shell';
import { Button } from '@/components/ui/button';
import { fetchDeck, saveOutline } from '@/lib/compose/client';
import { type OutlineCard, type OutlineEntry, outlineOf } from '@/lib/compose/compose';
import type { SlideDeck } from '@/lib/sdk';
import { publishSlideUpdate, SLIDE_EDITED_EVENT } from '@/lib/slide-update';
import { slideIds } from '@/lib/slides';
import { useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { type DraftCard, draftUid, OutlineEditor, SyntaxHelp } from './outline-editor';

const SAVE_DELAY_MS = 700;

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

function writable(deck: SlideDeck | null): boolean {
  if (!deck || deck.renderMode === 'compiled') return false;
  if (deck.renderMode === 'generic') return true;
  const template =
    deck.template ||
    deck.meta?.template ||
    (deck.meta?.theme && slideIds.includes(deck.meta.theme) ? deck.meta.theme : undefined);
  return !(template && slideIds.includes(template));
}

function toCard(entry: OutlineEntry, uid = draftUid()): DraftCard {
  return {
    uid,
    key: entry.key,
    markdown: entry.markdown,
    sample: entry.sample,
    title: entry.title,
    layout: entry.layout,
  };
}

function fromDeck(deck: SlideDeck, previous: DraftCard[] | null): DraftCard[] {
  const uids = new Map(previous?.filter((c) => c.key).map((c) => [c.key, c.uid]));
  return outlineOf(deck).map((entry) => toCard(entry, uids.get(entry.key)));
}

/**
 * The deck as a linked Markdown outline: edits rebuild only the slides they
 * touch, and text typed on the canvas shows up here.
 */
export function OutlinePanel({
  slideId,
  index,
  onSelectPage,
  onClose,
  compact = false,
}: {
  slideId: string;
  index: number;
  onSelectPage: (index: number) => void;
  onClose: () => void;
  compact?: boolean;
}) {
  const t = useLocale();
  const tc = t.compose;
  const [deck, setDeck] = useState<SlideDeck | null | undefined>(undefined);
  const [cards, setCards] = useState<DraftCard[] | null>(null);
  const [state, setState] = useState<SaveState>('idle');
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saving = useRef(false);
  const again = useRef(false);
  const ownUpdate = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const editing = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void fetchDeck(slideId).then((loaded) => {
      if (cancelled) return;
      setDeck(loaded);
      if (loaded && writable(loaded)) setCards(fromDeck(loaded, null));
    });
    return () => {
      cancelled = true;
    };
  }, [slideId]);

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const next = (event as CustomEvent<SlideDeck>).detail;
      if (ownUpdate.current || !next || next.id !== slideId) return;
      setDeck(next);
      if (!writable(next) || timer.current || saving.current) return;
      setCards((current) => fromDeck(next, current));
    };
    let seq = 0;
    const onEdited = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== slideId) return;
      const mine = ++seq;
      void fetchDeck(slideId).then((next) => {
        if (mine !== seq || !next) return;
        setDeck(next);
        if (!writable(next) || timer.current || saving.current) return;
        setCards((current) => fromDeck(next, current));
      });
    };
    window.addEventListener('open-slide:compiled-update', onUpdate);
    window.addEventListener(SLIDE_EDITED_EVENT, onEdited);
    return () => {
      window.removeEventListener('open-slide:compiled-update', onUpdate);
      window.removeEventListener(SLIDE_EDITED_EVENT, onEdited);
    };
  }, [slideId]);

  const save = useCallback(async () => {
    timer.current = undefined;
    if (saving.current) {
      again.current = true;
      return;
    }
    const snapshot = cardsRef.current;
    if (!snapshot) return;
    const payload: OutlineCard[] = [];
    const sent: DraftCard[] = [];
    for (const card of snapshot) {
      const text = card.markdown?.trim() ? card.markdown : null;
      if (card.key && (!card.dirty || text === null)) payload.push({ key: card.key });
      else if (text !== null)
        payload.push(card.key ? { key: card.key, markdown: text } : { markdown: text });
      else continue;
      sent.push(card);
    }
    if (!payload.length) return;
    saving.current = true;
    setState('saving');
    try {
      const saved = await saveOutline(slideId, payload);
      ownUpdate.current = true;
      publishSlideUpdate({ slide: saved });
      ownUpdate.current = false;
      setDeck(saved);
      const entries = outlineOf(saved);
      const entryOf = new Map(sent.map((card, i) => [card.uid, entries[i]]));
      const sentText = new Map(sent.map((card) => [card.uid, card.markdown]));
      setCards((current) =>
        (current ?? []).map((card) => {
          const entry = entryOf.get(card.uid);
          if (!entry) return card;
          if (sentText.get(card.uid) !== card.markdown) return { ...card, key: entry.key };
          if (card.dirty) return { ...card, key: entry.key, dirty: false, sample: false };
          return toCard(entry, card.uid);
        }),
      );
      setState('saved');
    } catch {
      setState('error');
    } finally {
      saving.current = false;
      if (again.current) {
        again.current = false;
        timer.current = setTimeout(() => void save(), SAVE_DELAY_MS);
      }
    }
  }, [slideId]);

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void save();
      }
    },
    [save],
  );

  const onChange = (next: DraftCard[]) => {
    setCards(next);
    setState('idle');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_DELAY_MS);
  };

  useEffect(() => {
    if (editing.current) return;
    rootRef.current
      ?.querySelector(`[data-outline-card="${index}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const status: ReactNode =
    state === 'saving' ? (
      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        {tc.outlineSaving}
      </span>
    ) : state === 'saved' ? (
      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Check className="size-3" />
        {tc.outlineSaved}
      </span>
    ) : state === 'error' ? (
      <button
        type="button"
        onClick={() => void save()}
        className="flex items-center gap-1 text-[11px] text-destructive"
      >
        <TriangleAlert className="size-3" />
        {tc.outlineFailed}
      </button>
    ) : null;

  const body =
    deck === undefined ? (
      <p className="px-4 py-6 text-[12.5px] text-muted-foreground">{tc.outlineLoading}</p>
    ) : !writable(deck) || !cards ? (
      <div className="flex flex-col gap-3 px-4 py-5">
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">{tc.outlineCode}</p>
        {deck && deck.pages.length > 0 && (
          <ol className="flex flex-col gap-1">
            {deck.pages.map((page, i) => (
              <li key={page.id ?? i}>
                <button
                  type="button"
                  onClick={() => onSelectPage(i)}
                  className={cn(
                    'flex w-full items-baseline gap-2 rounded-[5px] px-2 py-1.5 text-left text-[12.5px] hover:bg-foreground/[0.05]',
                    i === index && 'bg-foreground/[0.06]',
                  )}
                >
                  <span className="font-mono text-[10.5px] text-muted-foreground">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="truncate">{page.title || page.name || ''}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    ) : (
      <div
        ref={rootRef}
        className={cn(compact ? 'px-3 pt-1 pb-24' : 'px-3 py-3')}
        onFocusCapture={() => {
          editing.current = true;
        }}
        onBlurCapture={() => {
          editing.current = false;
        }}
      >
        <OutlineEditor
          cards={cards}
          onChange={onChange}
          onFocusCard={onSelectPage}
          compact={compact}
          current={index}
          toolbar={
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0">{status}</span>
              <SyntaxHelp />
            </div>
          }
        />
      </div>
    );

  if (compact) return <div data-outline-panel>{body}</div>;

  return (
    <PanelShell
      uiAttr="design"
      header={
        <>
          <div className="flex min-w-0 items-center gap-2">
            <ListTree className="size-3.5 text-muted-foreground" />
            <span className="font-heading text-[12px] font-semibold tracking-tight">
              {tc.outlineTitle}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label={tc.outlineClose}
          >
            <X className="size-3.5" />
          </Button>
        </>
      }
    >
      <div data-outline-panel>{body}</div>
    </PanelShell>
  );
}

export function OutlineToggleButton({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  const tc = useLocale().compose;
  return (
    <Button
      size="sm"
      variant={active ? 'default' : 'ghost'}
      onClick={onToggle}
      aria-label={tc.outlineTitle}
      aria-pressed={active}
      data-design-ui
      data-outline-toggle
      title={tc.outlineToggle}
    >
      <ListTree className="size-3.5" />
      <span className="hidden lg:inline">{tc.outlineTitle}</span>
      <kbd className="ml-1 hidden rounded-[3px] bg-foreground/10 px-1 font-mono text-[9.5px] tracking-[0.04em] lg:inline">
        L
      </kbd>
    </Button>
  );
}
