import { Radio, Users } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Questions } from '@/components/live/questions';
import { useLive } from '@/components/live/use-live';
import { useDocumentTitle } from '@/lib/use-document-title';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

export function Live() {
  const { roomId = '' } = useParams();
  return <LivePage key={roomId} id={roomId} />;
}

function LivePage({ id }: { id: string }) {
  const live = useLive(id);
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
        {view.audience > 1 && (
          <span
            className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
            title={format(t.watching, { count: view.audience })}
          >
            <Users className="size-3.5" />
            {view.audience}
          </span>
        )}
      </header>
      <div className="mx-auto w-full max-w-xl px-4 pb-12 sm:px-6">
        <Questions live={live} />
      </div>
    </main>
  );
}
