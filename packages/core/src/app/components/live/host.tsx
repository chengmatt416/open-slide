import { Check, Copy, Eye, EyeOff, Radio, Users } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { PresenterCommand } from '@/components/present/use-presenter-channel';
import { Button } from '@/components/ui/button';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { Questions } from './questions';
import { useLive } from './use-live';

type Session = { id: string; key: string; network?: string };
export type LiveStats = { audience: number; questions: number };
type ToProjection = (message: PresenterCommand) => void;
type Props = {
  slideId: string;
  title: string;
  toProjection: ToProjection;
  onActive: (active: boolean) => void;
  onStats: (stats: LiveStats | null) => void;
};

export function LivePanel({ slideId, title, toProjection, onActive, onStats }: Props) {
  const [session, setSession] = useState<Session>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const t = useLocale().live;
  useEffect(() => () => onActive(false), [onActive]);

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch('/__live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slideId, title }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setSession(await response.json());
      onActive(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="min-h-48 min-w-0 flex-1 overflow-y-auto rounded-[10px] bg-background p-4 text-sm ring-1 ring-white/10 lg:min-h-0">
      {session ? (
        <Host
          key={session.id}
          session={session}
          toProjection={toProjection}
          onStats={onStats}
          stop={() => {
            setSession(undefined);
            onActive(false);
          }}
        />
      ) : (
        <div className="flex min-h-full flex-col gap-4">
          <div>
            <h2 className="flex items-center gap-2 font-heading font-semibold">
              <Radio className="size-4" />
              {t.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t.intro}</p>
          </div>
          <div className="mt-auto space-y-2">
            {error && (
              <p role="alert" className="text-xs leading-relaxed text-red-300">
                {t.failed}
              </p>
            )}
            <Button size="lg" className="w-full" disabled={busy} onClick={start}>
              {busy ? t.starting : t.start}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

// The projection drops a question or QR code it hasn't heard about for a
// while, so a closed presenter window can't leave one on screen.
const PROJECTION_REPEAT_MS = 4000;

function Host({
  session,
  toProjection,
  stop,
  onStats,
}: {
  session: Session;
  toProjection: ToProjection;
  stop: () => void;
  onStats: (stats: LiveStats | null) => void;
}) {
  const strings = useLocale();
  const t = strings.live;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [projectQr, setProjectQr] = useState(false);
  const live = useLive(session.id, session.key);
  const { view, send, ended } = live;
  // On localhost the copied link would only work on this machine, so prefer
  // the LAN address Vite reports when the dev server runs with --host.
  const network = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? session.network
    : undefined;
  const url = new URL(`${import.meta.env.BASE_URL}live/${session.id}`, network || location.origin)
    .href;
  const openQuestions = view?.questions.filter((q) => !q.answered).length ?? 0;
  const audience = view?.audience;
  const spotlight = view?.questions.find((q) => q.id === view.spotlight);
  const spotlightText = spotlight?.text;
  const spotlightVotes = spotlight?.votes ?? 0;

  useEffect(() => {
    if (spotlightText === undefined) return;
    const show = () =>
      toProjection({ type: 'question', question: { text: spotlightText, votes: spotlightVotes } });
    show();
    const timer = setInterval(show, PROJECTION_REPEAT_MS);
    return () => clearInterval(timer);
  }, [spotlightText, spotlightVotes, toProjection]);
  useEffect(() => {
    if (spotlightText === undefined) return;
    return () => toProjection({ type: 'question', question: null });
  }, [spotlightText, toProjection]);

  useEffect(() => {
    if (!projectQr) return;
    const show = () => toProjection({ type: 'qr', url });
    show();
    const timer = setInterval(show, PROJECTION_REPEAT_MS);
    return () => {
      clearInterval(timer);
      toProjection({ type: 'qr', url: null });
    };
  }, [projectQr, url, toProjection]);

  useEffect(() => {
    if (audience === undefined) return onStats(null);
    onStats({ audience, questions: openQuestions });
  }, [audience, openQuestions, onStats]);
  useEffect(() => () => onStats(null), [onStats]);

  useEffect(() => {
    const end = () => send({ type: 'end' });
    window.addEventListener('pagehide', end);
    return () => {
      window.removeEventListener('pagehide', end);
      end();
    };
  }, [send]);

  useEffect(() => {
    if (!confirmEnd) return;
    const timer = setTimeout(() => setConfirmEnd(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmEnd]);

  if (!view)
    return (
      <div className="space-y-3">
        <p role="status">{ended ? t.ended : t.connecting}</p>
        <Button variant="outline" onClick={stop}>
          {strings.common.close}
        </Button>
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-wider text-emerald-300">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full rounded-full bg-emerald-400 opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
          </span>
          LIVE
        </span>
        <span
          className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums"
          title={format(t.watching, { count: view.audience })}
        >
          <Users className="size-3.5" />
          {view.audience}
        </span>
        <Button
          variant={confirmEnd ? 'destructive' : 'ghost'}
          size="sm"
          className={cn('ml-auto', !confirmEnd && 'text-red-300')}
          onClick={() => {
            if (!confirmEnd) return setConfirmEnd(true);
            send({ type: 'end' });
            stop();
          }}
        >
          {confirmEnd ? t.endConfirm : t.end}
        </Button>
      </div>
      <Invite url={url} label={t.audience} />
      <Button variant="outline" className="w-full" onClick={() => setProjectQr(!projectQr)}>
        {projectQr ? <EyeOff /> : <Eye />}
        {projectQr ? t.hideQr : t.showQr}
      </Button>
      <Questions live={live} moderate />
    </div>
  );
}

function Invite({ url, label }: { url: string; label: string }) {
  const t = useLocale().live;
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <QRCodeSVG
        value={url}
        title={label}
        size={184}
        marginSize={4}
        className="mx-auto max-w-full rounded-md"
      />
      <div className="flex gap-2">
        <input
          aria-label={label}
          value={url}
          readOnly
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 font-mono text-xs text-muted-foreground"
        />
        <Button
          variant="secondary"
          size="sm"
          aria-label={t.copy}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              toast.error(t.copyHint);
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
      {/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url) && (
        <p className="text-xs leading-relaxed text-amber-300">{t.local}</p>
      )}
    </div>
  );
}
