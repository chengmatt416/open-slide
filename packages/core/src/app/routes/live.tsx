import {
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Maximize,
  Radio,
  ShieldCheck,
  Square,
  Sun,
  Users,
} from 'lucide-react';
import { type PointerEvent, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { FrameCanvas } from '@/components/live/frame-canvas';
import { PersonalNotes, Questions } from '@/components/live/questions';
import { type LiveConnection, useLive } from '@/components/live/use-live';
import { createLaserBus, RemoteLaser } from '@/components/present/remote-laser';
import { Button } from '@/components/ui/button';
import {
  type LaserPoint,
  type Navigation,
  pageIndexes,
  showsQuestions,
  showsSlides,
} from '@/lib/live-room';
import { useDocumentTitle } from '@/lib/use-document-title';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

export function Live() {
  const { roomId = '' } = useParams();
  const key = new URLSearchParams(useLocation().hash.slice(1)).get('key') || undefined;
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
  const [laserOn, setLaserOn] = useState(false);
  const armed = laserOn && !!access && !!view?.canControl;
  const pad = useLaserPad(live, armed);
  if (!view)
    return (
      <main
        className="grid min-h-dvh place-items-center bg-background px-6 text-center text-sm text-muted-foreground"
        role="status"
      >
        {live.ended ? t.ended : t.connecting}
      </main>
    );
  const position = view.position;
  const slides = !!access || showsSlides(view.mode);
  const qa = showsQuestions(view.mode);
  const onlySlides = !access && slides && !qa;
  return (
    <main
      className={cn(
        'min-h-dvh bg-background text-foreground',
        onlySlides && 'dark flex h-dvh flex-col bg-black',
      )}
    >
      <header className="mx-auto flex h-14 w-full max-w-6xl shrink-0 items-center gap-3 px-4 sm:px-6">
        <span
          className={cn(
            'flex shrink-0 items-center gap-1.5 font-mono text-xs font-semibold tracking-wider',
            view.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500',
          )}
        >
          <Radio className="size-4" />
          {view.connected ? 'LIVE' : t.paused}
        </span>
        <h1 className="min-w-0 flex-1 truncate font-heading text-sm font-semibold">{view.title}</h1>
        {!access && view.audience > 1 && (
          <span
            className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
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
            (!access && slides && qa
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
              access && 'lg:static',
              armed && 'ring-2 ring-red-500/70',
            )}
          >
            <div className="absolute inset-0 grid place-items-center">
              <div
                {...pad.handlers}
                className={cn(
                  'relative aspect-video w-[min(100cqw,calc(100cqh*16/9))] overflow-hidden',
                  armed && 'cursor-crosshair touch-none',
                )}
              >
                {position?.blackout ? (
                  <div
                    className={cn(
                      'absolute inset-0',
                      position.blackout === 'white' ? 'bg-white' : 'bg-black',
                    )}
                  />
                ) : live.hasFrame ? (
                  <FrameCanvas bus={live.frames} label={view.title} />
                ) : (
                  <p className="absolute inset-0 grid place-items-center text-sm text-white/70">
                    {view.connected ? t.waiting : t.paused}
                  </p>
                )}
                <RemoteLaser bus={live.laser} />
                {access && <RemoteLaser bus={pad.local} />}
              </div>
            </div>
            {!view.connected && live.hasFrame && (
              <p className="absolute inset-x-0 top-0 bg-amber-500/90 px-3 py-1.5 text-center text-xs font-medium text-black">
                {t.paused}
              </p>
            )}
            {armed && (
              <p className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-red-500/90 px-3 py-1 text-xs font-medium text-white">
                {t.laserHint}
              </p>
            )}
            {!access && document.fullscreenEnabled && (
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
        {access && <Remote live={live} laserOn={laserOn} onLaser={() => setLaserOn((on) => !on)} />}
        {!access && !slides && !qa && (
          <p className="py-12 text-center text-sm text-muted-foreground">{t.paused}</p>
        )}
        {qa && <Questions live={live} />}
      </div>
    </main>
  );
}

function Remote({
  live,
  laserOn,
  onLaser,
}: {
  live: LiveConnection;
  laserOn: boolean;
  onLaser: () => void;
}) {
  const { view, send } = live;
  const t = useLocale();
  const p = view?.position;
  if (!view) return null;
  if (!p)
    return (
      <p className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
        {t.live.noProjection}
      </p>
    );
  const control = (command: Navigation) => {
    navigator.vibrate?.(8);
    send({ type: 'navigate', revision: view.revision, command });
  };
  const disabled = !view.canControl;
  const first = p.index === 0 && !p.stepIndex;
  const last = p.index === p.pageCount - 1 && p.stepIndex >= p.stepCount;
  return (
    <div className="mb-6 space-y-4">
      <div
        className={cn(
          'flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm',
          view.canControl
            ? 'border-emerald-500/40 bg-emerald-500/10'
            : 'border-amber-500/40 bg-amber-500/10',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ShieldCheck
            className={cn(
              'size-4 shrink-0',
              view.canControl ? 'text-emerald-500' : 'text-amber-500',
            )}
          />
          <strong className="truncate">{view.me}</strong>
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {view.canControl
            ? t.live.inControl
            : view.connected
              ? format(t.live.controlledBy, { names: view.leaders?.join(', ') || '—' })
              : t.live.paused}
        </span>
      </div>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
        <Button
          aria-label={t.present.prevSlideAria}
          variant="outline"
          className="h-20 text-base"
          disabled={disabled || first}
          onClick={() => control({ type: 'prev' })}
        >
          <ArrowLeft className="size-5" />
          {t.presenter.prev}
        </Button>
        <Button
          aria-label={t.present.nextSlideAria}
          className="h-20 text-base"
          disabled={disabled || last}
          onClick={() => control({ type: 'next' })}
        >
          {t.presenter.next}
          <ArrowRight className="size-5" />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button
          variant={laserOn && !disabled ? 'destructive' : 'outline'}
          className="h-12 flex-col gap-0.5 text-xs"
          aria-pressed={laserOn && !disabled}
          disabled={disabled}
          onClick={onLaser}
        >
          <Crosshair className="size-4" />
          {t.live.laser}
        </Button>
        {(['black', 'white'] as const).map((mode) => (
          <Button
            key={mode}
            aria-label={mode === 'black' ? t.present.blackoutAria : t.present.whiteoutAria}
            variant={p.blackout === mode ? 'default' : 'outline'}
            className="h-12 flex-col gap-0.5 text-xs"
            disabled={disabled}
            onClick={() => control({ type: 'toggle-blackout', mode })}
          >
            {mode === 'black' ? <Square className="size-4" /> : <Sun className="size-4" />}
            {mode === 'black' ? t.presenter.black : t.presenter.white}
          </Button>
        ))}
      </div>
      <label className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="shrink-0">{t.live.page}</span>
        <select
          className="h-11 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm text-foreground"
          aria-label={t.live.page}
          value={p.index}
          disabled={disabled}
          onChange={(e) => control({ type: 'goto', index: Number(e.target.value) })}
        >
          {pageIndexes(p.pageCount).map((i) => (
            <option key={i + 1} value={i}>
              {t.live.page} {i + 1}
            </option>
          ))}
        </select>
        {p.stepCount > 0 && (
          <span className="shrink-0 tabular-nums">
            {p.stepIndex}/{p.stepCount}
          </span>
        )}
      </label>
      <PersonalNotes live={live} />
    </div>
  );
}
