import { ArrowLeft, ArrowRight, Radio, ShieldCheck, Square, Sun, Users } from 'lucide-react';
import { useLocation, useParams } from 'react-router-dom';
import { PersonalNotes, Questions } from '@/components/live/questions';
import { type LiveConnection, useLive } from '@/components/live/use-live';
import { Button } from '@/components/ui/button';
import { type Navigation, pageIndexes } from '@/lib/live-room';
import { useDocumentTitle } from '@/lib/use-document-title';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

export function Live() {
  const { roomId = '' } = useParams();
  const key = new URLSearchParams(useLocation().hash.slice(1)).get('key') || undefined;
  return <LivePage key={roomId + key} id={roomId} access={key} />;
}

function LivePage({ id, access }: { id: string; access?: string }) {
  const live = useLive(id, access);
  const { view } = live;
  const t = useLocale().live;
  useDocumentTitle(view?.title);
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
  return (
    <main className="min-h-dvh bg-background text-foreground">
      <header className="mx-auto flex h-14 w-full max-w-xl items-center gap-3 px-4 sm:px-6">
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
      <div className="mx-auto w-full max-w-xl px-4 pb-12 sm:px-6">
        {access && <Remote live={live} />}
        <Questions live={live} />
      </div>
    </main>
  );
}

function Remote({ live }: { live: LiveConnection }) {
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
          {view.canControl ? t.live.inControl : t.live.paused}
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
      <div className="grid grid-cols-2 gap-2">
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
