import {
  AArrowDown,
  AArrowUp,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Crosshair,
  Maximize,
  QrCode,
  Radio,
  Square,
  Sun,
  Users,
} from 'lucide-react';
import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { FrameCanvas } from '@/components/live/frame-canvas';
import { PersonalNotes, Questions } from '@/components/live/questions';
import { type LiveConnection, useLive } from '@/components/live/use-live';
import { NoteMarkdown } from '@/components/note-markdown';
import { createLaserBus, RemoteLaser } from '@/components/present/remote-laser';
import { Button } from '@/components/ui/button';
import {
  type LaserPoint,
  type Navigation,
  pageIndexes,
  showsQuestions,
  showsSlides,
} from '@/lib/live-room';
import { type LocaleId, showLocale } from '@/lib/locale-store';
import { AUDIENCE_LANGUAGES } from '@/lib/speakers';
import { useDocumentTitle } from '@/lib/use-document-title';
import { format, useLocale } from '@/lib/use-locale';
import { useNow } from '@/lib/use-now';
import { cn, formatClock } from '@/lib/utils';

export function Live() {
  const { roomId = '' } = useParams();
  const location = useLocation();
  const key = new URLSearchParams(location.hash.slice(1)).get('key') || undefined;
  const lang = new URLSearchParams(location.search).get('lang');
  useEffect(() => {
    if (!key && AUDIENCE_LANGUAGES.includes(lang as LocaleId)) showLocale(lang as LocaleId);
  }, [key, lang]);
  return <LivePage key={roomId + key} id={roomId} access={key} />;
}

const LASER_INTERVAL_MS = 45;

function useLaserPad(live: LiveConnection, armed: boolean) {
  const local = useMemo(createLaserBus, []);
  const last = useRef(0);
  const down = useRef(false);
  const pending = useRef<LaserPoint | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { send } = live;
  const emit = (point: LaserPoint | null) => {
    last.current = performance.now();
    local.emit(point);
    send({ type: 'laser', point });
  };
  const settle = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    pending.current = null;
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
    const point = {
      x: clamp((e.clientX - box.left) / box.width),
      y: clamp((e.clientY - box.top) / box.height),
    };
    const wait = LASER_INTERVAL_MS - (performance.now() - last.current);
    if (wait <= 0) {
      settle();
      emit(point);
      return;
    }
    pending.current = point;
    timer.current ??= setTimeout(() => {
      const latest = pending.current;
      settle();
      if (latest) emit(latest);
    }, wait);
  };
  const end = () => {
    if (!down.current) return;
    down.current = false;
    settle();
    emit(null);
  };
  const handlers = armed
    ? {
        onPointerDown(e: PointerEvent<HTMLElement>) {
          down.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = 0;
          move(e);
        },
        onPointerMove(e: PointerEvent<HTMLElement>) {
          if (down.current) move(e);
        },
        onPointerUp: end,
        onPointerCancel: end,
      }
    : {};
  return { local, handlers };
}

function LivePage({ id, access }: { id: string; access?: string }) {
  const live = useLive(id, access);
  const { view } = live;
  const t = useLocale().live;
  useDocumentTitle(view?.title);
  const screen = useRef<HTMLDivElement>(null);
  if (!view)
    return (
      <main
        className={cn(
          'grid min-h-dvh place-items-center text-sm',
          access ? 'dark bg-[#0b0b0c] text-white/60' : 'bg-background text-muted-foreground',
        )}
        role="status"
      >
        {live.ended ? t.ended : t.connecting}
      </main>
    );
  if (access) return <PresenterRemote live={live} />;
  const slides = showsSlides(view.mode);
  const qa = showsQuestions(view.mode);
  const onlySlides = slides && !qa;
  const position = view.position;
  return (
    <main
      className={cn(
        'min-h-dvh bg-background text-foreground',
        onlySlides && 'dark flex h-dvh flex-col bg-black',
      )}
    >
      <header className="mx-auto flex h-14 w-full max-w-6xl shrink-0 items-center gap-3 px-4 sm:px-6">
        <LiveBadge connected={view.connected} />
        <h1 className="min-w-0 flex-1 truncate font-heading text-sm font-semibold">{view.title}</h1>
        {view.audience > 1 && (
          <span
            className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums sm:inline-flex"
            title={format(t.watching, { count: view.audience })}
          >
            <Users className="size-3.5" />
            {view.audience}
          </span>
        )}
        {position && (
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums">
            {position.index + 1} / {position.pageCount}
          </span>
        )}
      </header>
      <div
        className={cn(
          'mx-auto w-full',
          onlySlides ? 'min-h-0 flex-1' : 'px-4 pb-12 sm:px-6',
          !onlySlides &&
            (slides && qa
              ? 'max-w-6xl gap-7 lg:grid lg:grid-cols-[1.55fr_1fr] lg:pt-6'
              : 'max-w-xl'),
        )}
      >
        {slides && (
          <div
            ref={screen}
            className={cn(
              'relative overflow-hidden bg-black text-white [container-type:size]',
              onlySlides ? 'h-full' : 'mb-5 aspect-video rounded-xl lg:sticky lg:top-5',
            )}
          >
            <div className="absolute inset-0 grid place-items-center">
              <div className="relative aspect-video w-[min(100cqw,calc(100cqh*16/9))] overflow-hidden">
                <Screen live={live} />
                <RemoteLaser bus={live.laser} />
              </div>
            </div>
            {!view.connected && live.hasFrame && (
              <p className="absolute inset-x-0 top-0 bg-amber-500/90 px-3 py-1.5 text-center text-xs font-medium text-black">
                {t.paused}
              </p>
            )}
            {document.fullscreenEnabled && (
              <button
                type="button"
                aria-label={t.fullscreen}
                className="absolute right-2 bottom-2 rounded-full bg-black/55 p-3 text-white backdrop-blur"
                onClick={() =>
                  document.fullscreenElement
                    ? document.exitFullscreen()
                    : screen.current?.requestFullscreen()
                }
              >
                <Maximize className="size-4" />
              </button>
            )}
          </div>
        )}
        {!slides && !qa && (
          <p className="py-12 text-center text-sm text-muted-foreground">{t.paused}</p>
        )}
        {qa && <Questions live={live} />}
      </div>
    </main>
  );
}

function LiveBadge({ connected }: { connected: boolean }) {
  const t = useLocale().live;
  return (
    <span
      className={cn(
        'flex shrink-0 items-center gap-1.5 font-mono text-xs font-semibold tracking-wider',
        connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500',
      )}
    >
      <Radio className="size-4" />
      {connected ? 'LIVE' : t.paused}
    </span>
  );
}

function Screen({ live }: { live: LiveConnection }) {
  const t = useLocale().live;
  const view = live.view;
  const position = view?.position;
  if (position?.blackout)
    return (
      <div
        className={cn('absolute inset-0', position.blackout === 'white' ? 'bg-white' : 'bg-black')}
      />
    );
  if (live.hasFrame) return <FrameCanvas bus={live.frames} label={view?.title ?? ''} />;
  return (
    <p className="absolute inset-0 grid place-items-center text-sm text-white/70">
      {view?.connected ? t.waiting : t.paused}
    </p>
  );
}

const NOTE_SIZES = [15, 17, 20, 23, 27];
const NOTE_SIZE_KEY = 'open-slide:live-notes-size';

function useNoteSize() {
  const [size, setSize] = useState(() => {
    const stored = Number(globalThis.localStorage?.getItem(NOTE_SIZE_KEY));
    return Number.isInteger(stored) && stored >= 0 && stored < NOTE_SIZES.length ? stored : 1;
  });
  const change = (delta: number) =>
    setSize((current) => {
      const next = Math.min(NOTE_SIZES.length - 1, Math.max(0, current + delta));
      try {
        localStorage.setItem(NOTE_SIZE_KEY, String(next));
      } catch {}
      return next;
    });
  return [size, change] as const;
}

type Tab = 'notes' | 'qa' | 'pages';

// The phone in a speaker's hand: what is on screen, what to say, and the
// controls to move on, all reachable with one thumb.
function PresenterRemote({ live }: { live: LiveConnection }) {
  const strings = useLocale();
  const t = strings.live;
  const { view, send } = live;
  const [laserOn, setLaserOn] = useState(false);
  const [tab, setTab] = useState<Tab>('notes');
  const [size, changeSize] = useNoteSize();
  const [mine, setMine] = useState(false);
  const armed = laserOn && !!view?.canControl;
  const pad = useLaserPad(live, armed);
  const now = useNow(!!view?.started);
  const p = view?.position;
  if (!view || !p) return null;
  const control = (command: Navigation) => {
    navigator.vibrate?.(8);
    send({ type: 'navigate', revision: view.revision, command });
  };
  const disabled = !view.canControl;
  const first = p.index === 0 && !p.stepIndex;
  const last = p.index === p.pageCount - 1 && p.stepIndex >= p.stepCount;
  const qa = showsQuestions(view.mode);
  const sharing = view.mode !== 'remote';
  const open = view.questions.filter((q) => !q.answered).length;
  const activeTab = tab === 'qa' && !qa ? 'notes' : tab;
  const tabs: Tab[] = qa ? ['notes', 'qa', 'pages'] : ['notes', 'pages'];
  return (
    <main className="dark flex min-h-dvh flex-col bg-[#0b0b0c] text-foreground">
      <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-3 border-b border-white/[0.06] bg-[#0b0b0c]/90 px-4 backdrop-blur">
        <LiveBadge connected={view.connected} />
        <h1 className="min-w-0 flex-1 truncate text-[13px] font-medium text-white/80">
          {view.title}
        </h1>
        {view.started !== undefined && (
          <span
            className="shrink-0 font-mono text-[13px] text-white/60 tabular-nums"
            title={t.elapsed}
          >
            {formatClock(Math.max(0, Math.floor((now - view.started) / 1000)))}
          </span>
        )}
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-4 pb-44">
        <section className="relative">
          <div
            className={cn(
              'relative aspect-video overflow-hidden rounded-xl bg-black ring-1 ring-white/10',
              armed && 'ring-2 ring-red-500/80',
            )}
          >
            <div
              {...pad.handlers}
              className={cn('absolute inset-0', armed && 'cursor-crosshair touch-none')}
            >
              <Screen live={live} />
              <RemoteLaser bus={live.laser} />
              <RemoteLaser bus={pad.local} />
            </div>
            {armed && (
              <p className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-red-500/90 px-2.5 py-1 text-[11px] font-medium text-white">
                {t.laserHint}
              </p>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-[12px]">
            <span className="font-mono text-white/80 tabular-nums">
              {p.index + 1}
              <span className="text-white/35"> / {p.pageCount}</span>
              {p.stepCount > 0 && (
                <span className="ml-2 inline-flex translate-y-[-1px] gap-1 align-middle">
                  {pageIndexes(p.stepCount).map((i) => (
                    <span
                      key={i}
                      className={cn(
                        'size-1.5 rounded-full',
                        i < p.stepIndex ? 'bg-white/80' : 'bg-white/20',
                      )}
                    />
                  ))}
                </span>
              )}
            </span>
            <span
              className={cn(
                'min-w-0 truncate',
                view.canControl ? 'text-emerald-400' : 'text-amber-400',
              )}
            >
              {view.canControl
                ? `${view.me ?? ''} · ${t.inControl}`
                : `${t.controller} ${view.leaders?.join(', ') || '—'}`}
            </span>
          </div>
        </section>

        <nav className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-white/[0.06] p-1 text-[13px]">
          {tabs.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={activeTab === k}
              onClick={() => setTab(k)}
              className={cn(
                'flex h-9 items-center justify-center gap-1.5 rounded-md transition-colors',
                activeTab === k ? 'bg-white/[0.12] text-white' : 'text-white/55',
              )}
            >
              {k === 'notes' ? t.tabNotes : k === 'qa' ? t.tabQuestions : t.tabPages}
              {k === 'qa' && open > 0 && (
                <span className="rounded-full bg-emerald-400/20 px-1.5 text-[11px] text-emerald-300 tabular-nums">
                  {open}
                </span>
              )}
            </button>
          ))}
        </nav>

        {activeTab === 'notes' && (
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-white/45 uppercase">
                {t.speakerNotes}
              </span>
              <span className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t.textSize} −`}
                  disabled={size === 0}
                  onClick={() => changeSize(-1)}
                >
                  <AArrowDown className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t.textSize} +`}
                  disabled={size === NOTE_SIZES.length - 1}
                  onClick={() => changeSize(1)}
                >
                  <AArrowUp className="size-4" />
                </Button>
              </span>
            </div>
            <div
              className="leading-[1.6] text-white/90 [overflow-wrap:anywhere]"
              style={{ fontSize: NOTE_SIZES[size] }}
              data-live-script
            >
              {view.script ? (
                <NoteMarkdown text={view.script} />
              ) : (
                <p className="text-[14px] text-white/40">{t.noScript}</p>
              )}
            </div>
            {view.nextScript && (
              <p className="line-clamp-2 border-l-2 border-white/15 pl-3 text-[13px] leading-snug text-white/45">
                <span className="mr-1.5 font-semibold text-white/60">{t.nextUp}</span>
                {view.nextScript}
              </p>
            )}
            <div className="border-t border-white/[0.06] pt-3">
              <button
                type="button"
                aria-expanded={mine}
                onClick={() => setMine((v) => !v)}
                className="flex w-full items-center justify-between text-[12px] text-white/55"
              >
                {t.myNotes}
                <ChevronDown className={cn('size-4 transition-transform', mine && 'rotate-180')} />
              </button>
              {mine && (
                <div className="mt-3">
                  <PersonalNotes live={live} />
                </div>
              )}
            </div>
          </section>
        )}
        {activeTab === 'qa' && <Questions live={live} moderate />}
        {activeTab === 'pages' && (
          <ol className="grid grid-cols-5 gap-2">
            {pageIndexes(p.pageCount).map((i) => (
              <li key={i}>
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={i === p.index ? 'page' : undefined}
                  onClick={() => control({ type: 'goto', index: i })}
                  className={cn(
                    'h-12 w-full rounded-lg font-mono text-[14px] tabular-nums transition-colors disabled:opacity-40',
                    i === p.index
                      ? 'bg-white text-black'
                      : 'bg-white/[0.06] text-white/75 active:bg-white/[0.12]',
                  )}
                >
                  {i + 1}
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      <footer
        className="fixed inset-x-0 bottom-0 z-10 border-t border-white/[0.06] bg-[#0b0b0c]/95 px-4 pt-3 backdrop-blur"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mb-2 grid grid-cols-4 gap-2">
          <Tool
            label={t.laser}
            active={laserOn && !disabled}
            disabled={disabled}
            onClick={() => setLaserOn((on) => !on)}
            tone="red"
          >
            <Crosshair className="size-4" />
          </Tool>
          {(['black', 'white'] as const).map((mode) => (
            <Tool
              key={mode}
              label={mode === 'black' ? strings.presenter.black : strings.presenter.white}
              aria={mode === 'black' ? strings.present.blackoutAria : strings.present.whiteoutAria}
              active={p.blackout === mode}
              disabled={disabled}
              onClick={() => control({ type: 'toggle-blackout', mode })}
            >
              {mode === 'black' ? <Square className="size-4" /> : <Sun className="size-4" />}
            </Tool>
          ))}
          <Tool
            label={t.qrShort}
            aria={view.qr ? t.hideQr : t.showQr}
            active={!!view.qr}
            disabled={!sharing || !view.connected}
            onClick={() => send({ type: 'qr', visible: !view.qr })}
            tone="green"
          >
            <QrCode className="size-4" />
          </Tool>
        </div>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
          <Button
            aria-label={strings.present.prevSlideAria}
            variant="outline"
            className="h-16 border-white/10 bg-white/[0.04] text-base text-white"
            disabled={disabled || first}
            onClick={() => control({ type: 'prev' })}
          >
            <ArrowLeft className="size-5" />
            {strings.presenter.prev}
          </Button>
          <Button
            aria-label={strings.present.nextSlideAria}
            className="h-16 bg-white text-base text-black hover:bg-white/90"
            disabled={disabled || last}
            onClick={() => control({ type: 'next' })}
          >
            {strings.presenter.next}
            <ArrowRight className="size-5" />
          </Button>
        </div>
      </footer>
    </main>
  );
}

function Tool({
  label,
  aria,
  active,
  disabled,
  onClick,
  tone,
  children,
}: {
  label: string;
  aria?: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  tone?: 'red' | 'green';
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={aria ?? label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] transition-colors disabled:opacity-35',
        active
          ? tone === 'red'
            ? 'bg-red-500 text-white'
            : tone === 'green'
              ? 'bg-emerald-400 text-black'
              : 'bg-white text-black'
          : 'bg-white/[0.06] text-white/75 active:bg-white/[0.12]',
      )}
    >
      {children}
      {label}
    </button>
  );
}
