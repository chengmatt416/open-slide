import { Check, Loader2, MousePointerClick, Play, Square, WandSparkles, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getAuthHeaders } from '@/components/auth/auth-context';
import { useHistory } from '@/components/history-provider';
import { useInspector } from '@/components/inspector/inspector-provider';
import {
  FIELD_FILL,
  Field,
  SEGMENT_ITEM,
  SEGMENT_TRACK,
  Section,
} from '@/components/panel/panel-fields';
import { PanelShell } from '@/components/panel/panel-shell';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { parseAnimations } from '@/lib/animation/spec';
import { type Edit, useEditor } from '@/lib/inspector/use-editor';
import { diffPlan, type MotionChange, mergeChanges, toEdits } from '@/lib/motion/apply';
import { analyzePage, type PageAnalysis } from '@/lib/motion/measure';
import { previewPlan } from '@/lib/motion/preview';
import type { Role, RoledBlock } from '@/lib/motion/roles';
import {
  choreograph,
  MOTION_STYLE_IDS,
  MOTION_STYLES,
  type MotionEntry,
  type MotionOptions,
  type MotionStyleId,
  type Pacing,
  type Reveal,
  suggestDeckStyle,
  suggestStyle,
  type TransitionChoice,
  transitionFor,
} from '@/lib/motion/styles';
import { mountDeckOffscreen } from '@/lib/pptx/render';
import type { SlideDeck, SlideModule } from '@/lib/sdk';
import { publishSlideUpdate } from '@/lib/slide-update';
import { presetNameOf } from '@/lib/transition';
import { format, useLocale } from '@/lib/use-locale';
import { usePrefersReducedMotion } from '@/lib/use-prefers-reduced-motion';
import { cn } from '@/lib/utils';

type Scope = 'page' | 'deck';
type Notice = { tone: 'done' | 'error'; text: string; undo?: () => void };

const PACINGS: Pacing[] = ['relaxed', 'balanced', 'brisk'];
const REVEALS: Reveal[] = ['auto', 'click'];
const TRANSITIONS = [
  'none',
  'fade',
  'dip',
  'rise',
  'slide',
  'zoom',
  'wipe',
  'blur',
  'morph',
] as const;
const NOTICE_MS = 8000;

function pageLayer(index: number) {
  return document.querySelector<HTMLElement>(
    `[data-inspector-root] [data-osd-canvas] [data-osd-current-page="${index}"]`,
  );
}

function usePageAnalysis(index: number, total: number) {
  const [analysis, setAnalysis] = useState<PageAnalysis | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    const read = () => {
      if (!live) return;
      const layer = pageLayer(index);
      setAnalysis(layer ? analyzePage(layer, index, total) : null);
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 160);
    };
    const raf = requestAnimationFrame(read);
    void document.fonts?.ready.then(schedule);
    const root = document.querySelector('[data-inspector-root]');
    const observer = new MutationObserver(schedule);
    if (root)
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-animate', 'data-slide-loc', 'data-osd-current-page'],
      });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [index, total]);
  return analysis;
}

async function readDeck(slide: SlideModule): Promise<PageAnalysis[]> {
  const mounted = await mountDeckOffscreen(slide, 'osd-motion-read');
  try {
    return mounted.frames.map((frame, i) => analyzePage(frame, i, mounted.frames.length));
  } finally {
    mounted.dispose();
  }
}

/** The options a page's current motion was made with, if the wizard made it. */
function detectOptions(analysis: PageAnalysis): MotionOptions | null {
  if (analysis.existing.size === 0) return null;
  for (const style of MOTION_STYLE_IDS)
    for (const pacing of PACINGS)
      for (const reveal of REVEALS) {
        const options = { style, pacing, reveal };
        const planned = choreograph(analysis.blocks, options, analysis.shape);
        if (diffPlan(planned, analysis.existing).entries.length === 0) return options;
      }
  return null;
}

async function postTransition(slideId: string, page: number | null, name: string | null) {
  const res = await fetch('/__motion/transition', {
    method: 'POST',
    headers: getAuthHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ slideId, page, name }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; slide?: SlideDeck };
  if (!res.ok) throw new Error(body.error ?? `POST /__motion/transition → ${res.status}`);
  publishSlideUpdate(body);
}

export function MotionPanel({
  slideId,
  slide,
  index,
  total,
  onClose,
}: {
  slideId: string;
  slide: SlideModule;
  index: number;
  total: number;
  onClose: () => void;
}) {
  const t = useLocale();
  const tm = t.motion;
  const reduced = usePrefersReducedMotion();
  const history = useHistory();
  const { applyBatch } = useEditor(slideId);
  const { pendingCount, commitEdits } = useInspector();
  const analysis = usePageAnalysis(index, total);

  const [scope, setScope] = useState<Scope>('page');
  const [style, setStyle] = useState<MotionStyleId>('editorial');
  const [pacing, setPacing] = useState<Pacing>('balanced');
  const [reveal, setReveal] = useState<Reveal>('auto');
  const [transition, setTransition] = useState<TransitionChoice>('match');
  const [touched, setTouched] = useState(false);
  const [deck, setDeck] = useState<PageAnalysis[] | null>(null);
  const [deckState, setDeckState] = useState<'idle' | 'reading' | 'failed'>('idle');
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hoverLoc, setHoverLoc] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  const committedRef = useRef(false);
  useEffect(() => {
    if (committedRef.current || pendingCount === 0) return;
    committedRef.current = true;
    void commitEdits();
  }, [pendingCount, commitEdits]);

  const stopPreview = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
  }, []);
  useEffect(() => stopPreview, [stopPreview]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page ends the preview of the old one
  useEffect(() => stopPreview(), [index, stopPreview]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (scope !== 'deck') return;
    let live = true;
    setDeckState('reading');
    readDeck(slide).then(
      (pages) => {
        if (!live) return;
        setDeck(pages);
        setDeckState('idle');
      },
      () => live && setDeckState('failed'),
    );
    return () => {
      live = false;
    };
  }, [scope, slide]);

  const lastPageRef = useRef<number | null>(null);
  useEffect(() => {
    if (!analysis || lastPageRef.current === index) return;
    lastPageRef.current = index;
    const found = detectOptions(analysis);
    if (found) {
      setStyle(found.style);
      setPacing(found.pacing);
      setReveal(found.reveal);
    } else if (!touched) setStyle(suggestStyle(analysis.shape));
  }, [analysis, index, touched]);

  const suggestion = useMemo(() => {
    if (scope === 'deck' && deck) return suggestDeckStyle(deck.map((a) => a.shape));
    return analysis ? suggestStyle(analysis.shape) : null;
  }, [scope, deck, analysis]);

  useEffect(() => {
    if (scope === 'deck' && deck && !touched) setStyle(suggestDeckStyle(deck.map((a) => a.shape)));
  }, [scope, deck, touched]);

  const options = useMemo<MotionOptions>(
    () => ({ style, pacing, reveal }),
    [style, pacing, reveal],
  );
  const plan = useMemo(
    () => (analysis ? choreograph(analysis.blocks, options, analysis.shape) : []),
    [analysis, options],
  );

  const change = useMemo<MotionChange | null>(() => {
    if (scope === 'deck') {
      if (!deck) return null;
      return mergeChanges(
        deck.map((a) => diffPlan(choreograph(a.blocks, options, a.shape), a.existing)),
      );
    }
    return analysis ? diffPlan(plan, analysis.existing) : null;
  }, [scope, deck, analysis, plan, options]);

  const pages = slide.default ?? [];
  const ownTransition = scope === 'page' ? pages[index]?.transition : slide.transition;
  const effectiveTransition = pages[index]?.transition ?? slide.transition;
  const customTransition = Boolean(ownTransition) && !presetNameOf(ownTransition);
  const wantedTransition = transitionFor(style, transition);
  const transitionTarget = useMemo(() => {
    if (customTransition && transition === 'match') return undefined;
    const current =
      scope === 'page' ? presetNameOf(effectiveTransition) : presetNameOf(slide.transition);
    const next = scope === 'deck' && wantedTransition === 'none' ? null : wantedTransition;
    if ((current ?? 'none') === (next ?? 'none')) return undefined;
    return next;
  }, [
    customTransition,
    transition,
    scope,
    effectiveTransition,
    slide.transition,
    wantedTransition,
  ]);

  const pending = (change?.entries.length ?? 0) > 0 || transitionTarget !== undefined;
  const existingCount =
    scope === 'deck'
      ? (deck?.reduce((n, a) => n + a.existing.size, 0) ?? 0)
      : (analysis?.existing.size ?? 0);

  const play = useCallback(
    (entries: MotionEntry[]) => {
      stopPreview();
      const layer = pageLayer(index);
      if (!layer || entries.length === 0) return;
      setPlaying(true);
      stopRef.current = previewPlan(layer, entries, () => setPlaying(false));
    },
    [index, stopPreview],
  );

  const chooseStyle = (next: MotionStyleId) => {
    setStyle(next);
    setTouched(true);
    if (reduced || !analysis) return;
    play(choreograph(analysis.blocks, { style: next, pacing, reveal }, analysis.shape));
  };

  const run = async (edits: Edit[]) => {
    if (edits.length === 0) return 0;
    const { results } = await applyBatch(edits);
    return results.filter((r) => !r.ok).length;
  };

  const commit = async (remove: boolean) => {
    stopPreview();
    setBusy(true);
    setNotice(null);
    try {
      let target: MotionChange;
      if (remove) {
        const sources = scope === 'deck' ? (deck ?? []) : analysis ? [analysis] : [];
        target = mergeChanges(sources.map((a) => diffPlan([], a.existing)));
      } else target = change ?? { entries: [], previous: [] };
      const page = scope === 'page' ? index : null;
      const nextTransition = remove ? undefined : transitionTarget;
      const previousTransition =
        nextTransition === undefined ? undefined : (presetNameOf(ownTransition) ?? null);
      const forward = toEdits(target.entries);
      const backward = toEdits(target.previous);
      const failed = await run(forward);
      if (nextTransition !== undefined) await postTransition(slideId, page, nextTransition);
      const undo = async () => {
        await run(backward);
        if (previousTransition !== undefined)
          await postTransition(slideId, page, previousTransition);
      };
      const redo = async () => {
        await run(forward);
        if (nextTransition !== undefined) await postTransition(slideId, page, nextTransition);
      };
      history.record({ undo, redo, pageIndex: scope === 'page' ? index : undefined });
      const moved = target.entries.filter((e) => e.value).length;
      setNotice(
        failed > 0
          ? { tone: 'error', text: format(tm.partial, { count: failed }) }
          : {
              tone: 'done',
              text: remove ? tm.removedDone : format(tm.doneCount, { count: moved }),
              undo: () => {
                setNotice(null);
                void undo();
              },
            },
      );
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message || tm.failed });
    } finally {
      setBusy(false);
    }
  };

  const reading = scope === 'deck' && deckState === 'reading';
  const empty = analysis !== null && plan.length === 0;
  const stillCount = analysis?.blocks.filter((b) => b.role === 'chrome').length ?? 0;

  return (
    <PanelShell
      uiAttr="design"
      header={
        <>
          <div className="flex min-w-0 items-center gap-2">
            <WandSparkles className="size-3.5 text-muted-foreground" />
            <span className="font-heading text-[12px] font-semibold tracking-tight">
              {tm.title}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label={tm.closeAria}
          >
            <X className="size-3.5" />
          </Button>
        </>
      }
      actions={
        <div className="flex shrink-0 flex-col gap-2 border-t border-hairline bg-sidebar px-4 py-3">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={plan.length === 0 || busy}
              onClick={() => (playing ? stopPreview() : play(plan))}
              data-motion-preview
              className="w-[92px] justify-center"
            >
              {playing ? (
                <Square className="size-3 fill-current" />
              ) : (
                <Play className="size-3 fill-current" />
              )}
              {playing ? tm.stopPreview : tm.preview}
            </Button>
            <Button
              variant="brand"
              size="sm"
              disabled={!pending || busy || reading || empty}
              onClick={() => void commit(false)}
              className="flex-1 justify-center"
              data-motion-apply
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
              ) : !pending && change ? (
                <Check className="size-3.5" />
              ) : null}
              {busy
                ? tm.applying
                : !pending && change
                  ? tm.applied
                  : scope === 'deck'
                    ? format(tm.applyDeck, { count: deck?.length ?? total })
                    : tm.apply}
            </Button>
          </div>
          {reading && (
            <p className="text-[11px] text-muted-foreground">
              {format(tm.reading, { count: total })}
            </p>
          )}
          {deckState === 'failed' && scope === 'deck' && (
            <p className="text-[11px] text-destructive">{tm.readFailed}</p>
          )}
          {notice ? (
            <p
              role="status"
              className={cn(
                'flex items-center justify-between gap-2 text-[11px]',
                notice.tone === 'error' ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              <span className="min-w-0 truncate">{notice.text}</span>
              {notice.undo && (
                <button
                  type="button"
                  onClick={notice.undo}
                  className="shrink-0 font-medium text-foreground underline-offset-2 hover:underline"
                >
                  {tm.undo}
                </button>
              )}
            </p>
          ) : (
            existingCount > 0 && (
              <button
                type="button"
                disabled={busy || reading}
                onClick={() => void commit(true)}
                className="self-start text-[11px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:opacity-50"
              >
                {tm.remove}
              </button>
            )
          )}
        </div>
      }
    >
      <div className="px-4 pt-3 pb-1">
        <ToggleGroup
          size="sm"
          spacing={0.5}
          className={SEGMENT_TRACK}
          value={[scope]}
          onValueChange={(value) => {
            const next = value[0] as Scope | undefined;
            if (next) setScope(next);
          }}
          aria-label={tm.scopeLabel}
        >
          <ToggleGroupItem value="page" className={SEGMENT_ITEM}>
            {tm.scopePage}
          </ToggleGroupItem>
          <ToggleGroupItem value="deck" className={SEGMENT_ITEM}>
            {tm.scopeDeck}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <Section title={tm.styleSection}>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={tm.styleSection}>
          {MOTION_STYLE_IDS.map((id) => (
            <StyleCard
              key={id}
              id={id}
              pacing={pacing}
              selected={style === id}
              suggested={suggestion === id}
              onSelect={() => chooseStyle(id)}
            />
          ))}
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {tm.styles[style].description}
        </p>
      </Section>

      <Section title={tm.rhythmSection}>
        <Field label={tm.pace}>
          <ToggleGroup
            size="sm"
            spacing={0.5}
            className={SEGMENT_TRACK}
            value={[pacing]}
            onValueChange={(value) => {
              const next = value[0] as Pacing | undefined;
              if (next) setPacing(next);
            }}
            aria-label={tm.pace}
          >
            {PACINGS.map((p) => (
              <ToggleGroupItem key={p} value={p} className={SEGMENT_ITEM}>
                {tm.paces[p]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <Field label={tm.build}>
          <ToggleGroup
            size="sm"
            spacing={0.5}
            className={SEGMENT_TRACK}
            value={[reveal]}
            onValueChange={(value) => {
              const next = value[0] as Reveal | undefined;
              if (next) setReveal(next);
            }}
            aria-label={tm.build}
          >
            {REVEALS.map((r) => (
              <ToggleGroupItem key={r} value={r} className={SEGMENT_ITEM}>
                {tm.builds[r]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        {reveal === 'click' && (
          <p className="pl-[80px] text-[11px] leading-relaxed text-muted-foreground">
            {tm.buildHint}
          </p>
        )}
        <Field label={tm.transition}>
          <Select
            items={{
              match: format(tm.transitionMatched, {
                name: tm.transitionNames[MOTION_STYLES[style].transition],
              }),
              ...tm.transitionNames,
            }}
            value={transition}
            onValueChange={(next) => {
              if (next) setTransition(next as TransitionChoice);
            }}
          >
            <SelectTrigger
              size="sm"
              className={cn('w-full min-w-0 text-xs', FIELD_FILL)}
              aria-label={tm.transition}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="match" className="text-xs">
                  {format(tm.transitionMatched, {
                    name: tm.transitionNames[MOTION_STYLES[style].transition],
                  })}
                </SelectItem>
              </SelectGroup>
              <SelectSeparator />
              <SelectGroup>
                {TRANSITIONS.map((name) => (
                  <SelectItem key={name} value={name} className="text-xs">
                    {tm.transitionNames[name]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </Section>

      <Section title={tm.sequenceSection}>
        {scope === 'deck' && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">{tm.deckNote}</p>
        )}
        {empty ? (
          <p className="py-2 text-[11px] text-muted-foreground">{tm.empty}</p>
        ) : (
          <Sequence plan={plan} blocks={analysis?.blocks ?? []} onHover={setHoverLoc} />
        )}
        {stillCount > 0 && <p className="text-[11px] text-muted-foreground">{tm.stillNote}</p>}
      </Section>
      <Highlight index={index} loc={hoverLoc} />
    </PanelShell>
  );
}

type Row = {
  loc: string;
  role: Role;
  text: string;
  copies: number;
  effect: string;
  click: boolean;
  start: number;
  end: number;
  span: number;
};

function rowsOf(plan: MotionEntry[], blocks: RoledBlock<HTMLElement>[]): Row[] {
  const rows: Row[] = [];
  for (const entry of plan) {
    if (!entry.value) continue;
    const spec = parseAnimations(entry.value)[0];
    const owners = blocks.filter((b) => b.loc === entry.loc);
    if (!spec || owners.length === 0) continue;
    const copies = owners.length;
    const end = spec.delay + spec.stagger * (copies - 1) + spec.duration;
    rows.push({
      loc: entry.loc,
      role: owners[0].role,
      text: owners[0].text,
      copies,
      effect: spec.effect,
      click: spec.trigger === 'click',
      start: spec.delay,
      end,
      span: 0,
    });
  }
  let groupStart = 0;
  for (let i = 0; i <= rows.length; i++) {
    if (i === rows.length || (i > groupStart && rows[i].click)) {
      const span = Math.max(1, ...rows.slice(groupStart, i).map((r) => r.end));
      for (const row of rows.slice(groupStart, i)) row.span = span;
      groupStart = i;
    }
  }
  return rows;
}

function Sequence({
  plan,
  blocks,
  onHover,
}: {
  plan: MotionEntry[];
  blocks: RoledBlock<HTMLElement>[];
  onHover: (loc: string | null) => void;
}) {
  const t = useLocale();
  const rows = useMemo(() => rowsOf(plan, blocks), [plan, blocks]);
  return (
    <ol className="-mx-1 flex flex-col" onPointerLeave={() => onHover(null)}>
      {rows.map((row, i) => (
        <li key={row.loc}>
          {row.click && (
            <div className="flex items-center gap-1.5 px-1 pt-2 pb-1 text-[10px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
              <MousePointerClick className="size-3" aria-hidden />
              {t.motion.onClick}
              <span className="h-px flex-1 bg-hairline" aria-hidden />
            </div>
          )}
          <div
            onPointerEnter={() => onHover(row.loc)}
            className="grid grid-cols-[18px_minmax(0,1fr)_52px] items-center gap-2 rounded-[5px] px-1 py-1.5 transition-colors hover:bg-foreground/[0.04]"
          >
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              {String(i + 1).padStart(2, '0')}
            </span>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5 text-[11px]">
                <span className="font-medium text-foreground">
                  {t.motion.roles[row.role]}
                  {row.copies > 1 && (
                    <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                      ×{row.copies}
                    </span>
                  )}
                </span>
                <span className="truncate text-muted-foreground">
                  {
                    t.inspector.animationEffects[
                      row.effect as keyof typeof t.inspector.animationEffects
                    ]
                  }
                </span>
              </div>
              {row.text && (
                <div className="truncate text-[10.5px] text-muted-foreground/80">{row.text}</div>
              )}
            </div>
            <div className="relative h-1 rounded-full bg-foreground/[0.07]" aria-hidden>
              <div
                className="absolute inset-y-0 rounded-full bg-brand/70"
                style={{
                  left: `${(row.start / row.span) * 100}%`,
                  width: `${Math.max(6, ((row.end - row.start) / row.span) * 100)}%`,
                }}
              />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Highlight({ index, loc }: { index: number; loc: string | null }) {
  const [rects, setRects] = useState<DOMRect[]>([]);
  useEffect(() => {
    if (!loc) {
      setRects([]);
      return;
    }
    const layer = pageLayer(index);
    const nodes = layer?.querySelectorAll(`[data-slide-loc="${CSS.escape(loc)}"]`) ?? [];
    setRects([...nodes].map((n) => n.getBoundingClientRect()));
  }, [index, loc]);
  if (rects.length === 0) return null;
  return createPortal(
    rects.map((r) => (
      <div
        key={`${r.left}:${r.top}`}
        aria-hidden
        className="pointer-events-none fixed z-50 rounded-[3px] outline outline-[1.5px] outline-brand outline-offset-2"
        style={{ left: r.left, top: r.top, width: r.width, height: r.height }}
      />
    )),
    document.body,
  );
}

const STAGE_W = 1920;

const block = (loc: string, role: Role, order: number, index = 0): RoledBlock<null> => ({
  loc,
  role,
  order,
  index,
  kind: role === 'media' ? 'media' : 'text',
  rect: { x: 0, y: 0, w: 0, h: 0 },
  fontSize: 0,
  text: '',
  uppercase: false,
  tracked: false,
  siblingKey: role === 'item' ? 'items' : '',
  ref: null,
});

const MINI_BLOCKS = [
  block('e', 'eyebrow', 0),
  block('t', 'title', 1),
  block('m', 'media', 2),
  block('s', 'subtitle', 3),
  block('i', 'item', 4, 0),
  block('i', 'item', 5, 1),
  block('i', 'item', 6, 2),
  block('c', 'chrome', 7),
];

function StyleCard({
  id,
  pacing,
  selected,
  suggested,
  onSelect,
}: {
  id: MotionStyleId;
  pacing: Pacing;
  selected: boolean;
  suggested: boolean;
  onSelect: () => void;
}) {
  const t = useLocale();
  const reduced = usePrefersReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.07);
  const hoverRef = useRef(false);
  const stopRef = useRef<(() => void) | null>(null);
  const loopRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) =>
      setScale(entry.contentRect.width / STAGE_W || 0.07),
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const plan = useMemo(
    () => choreograph(MINI_BLOCKS, { style: id, pacing, reveal: 'auto' }),
    [id, pacing],
  );

  const stop = useCallback(() => {
    clearTimeout(loopRef.current);
    stopRef.current?.();
    stopRef.current = null;
  }, []);

  const play = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || reduced) return;
    stop();
    stopRef.current = previewPlan(
      stage,
      plan,
      () => {
        stopRef.current = null;
        if (hoverRef.current) loopRef.current = setTimeout(play, 500);
      },
      'data-mini',
    );
  }, [plan, reduced, stop]);

  useEffect(() => stop, [stop]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a card with a live preview, not a bare radio input
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      onPointerEnter={() => {
        hoverRef.current = true;
        play();
      }}
      onPointerLeave={() => {
        hoverRef.current = false;
      }}
      onFocus={play}
      title={t.motion.styles[id].description}
      className={cn(
        'group/card flex flex-col gap-1.5 rounded-[7px] p-1 text-left outline-none transition-[background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring/40',
        selected
          ? 'bg-foreground/[0.04] shadow-[0_0_0_1.5px_var(--color-brand)]'
          : 'hover:bg-foreground/[0.04]',
      )}
    >
      <div
        ref={boxRef}
        className="relative aspect-video w-full overflow-hidden rounded-[4px] bg-background shadow-[0_0_0_0.5px_oklch(0_0_0/0.12)] dark:shadow-[0_0_0_0.5px_oklch(1_0_0/0.12)]"
      >
        <div
          ref={stageRef}
          className="absolute top-0 left-0 origin-top-left"
          style={{ width: STAGE_W, height: 1080, transform: `scale(${scale})` }}
        >
          <MiniPage />
        </div>
        {suggested && (
          <span className="absolute top-1 right-1 rounded-[3px] bg-brand px-1 py-px font-mono text-[8.5px] font-medium tracking-[0.06em] text-brand-foreground uppercase">
            {t.motion.suggested}
          </span>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-1 px-0.5">
        <span className="shrink-0 text-[11px] font-medium text-foreground">
          {t.motion.styles[id].name}
        </span>
        <span className="truncate text-[10px] text-muted-foreground">
          {t.motion.transitionNames[MOTION_STYLES[id].transition]}
        </span>
      </div>
    </button>
  );
}

function MiniPage() {
  return (
    <>
      <div
        data-mini="e"
        className="absolute rounded-full bg-brand"
        style={mini(150, 190, 230, 30)}
      />
      <div data-mini="t" className="absolute" style={mini(150, 262, 1000, 190)}>
        <div className="h-[84px] w-full rounded-[10px] bg-foreground/85" />
        <div className="mt-[22px] h-[84px] w-[70%] rounded-[10px] bg-foreground/85" />
      </div>
      <div
        data-mini="s"
        className="absolute rounded-[8px] bg-foreground/30"
        style={mini(150, 500, 760, 34)}
      />
      {[0, 1, 2].map((n) => (
        <div
          key={n}
          data-mini="i"
          className="absolute flex items-center gap-[28px]"
          style={mini(150, 612 + n * 82, 760, 34)}
        >
          <span className="size-[26px] shrink-0 rounded-full bg-brand/70" />
          <span className="h-[30px] flex-1 rounded-[8px] bg-foreground/20" />
        </div>
      ))}
      <div
        data-mini="m"
        className="absolute rounded-[28px] bg-gradient-to-br from-foreground/[0.06] to-foreground/[0.16]"
        style={mini(1220, 190, 550, 700)}
      />
      <div className="absolute rounded-[6px] bg-foreground/15" style={mini(150, 960, 64, 22)} />
    </>
  );
}

const mini = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
});

export function MotionToggleButton({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  const t = useLocale();
  return (
    <Button
      size="sm"
      variant={active ? 'default' : 'ghost'}
      onClick={onToggle}
      aria-label={t.motion.toggle}
      aria-pressed={active}
      data-design-ui
      title={t.motion.toggleTitle}
    >
      <WandSparkles className="size-3.5" />
      <span className="hidden lg:inline">{t.motion.toggle}</span>
      <kbd className="ml-1 hidden rounded-[3px] bg-foreground/10 px-1 font-mono text-[9.5px] tracking-[0.04em] lg:inline">
        M
      </kbd>
    </Button>
  );
}
