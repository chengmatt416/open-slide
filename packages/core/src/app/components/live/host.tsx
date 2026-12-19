import {
  Check,
  Copy,
  Eye,
  EyeOff,
  MessageCircleQuestion,
  MonitorPlay,
  Plus,
  Presentation,
  Radio,
  ScreenShare,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  type ComponentType,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { toast } from 'sonner';
import { getAuthHeaders } from '@/components/auth/auth-context';
import {
  type PresenterCommand,
  type PresenterState,
  usePresenterChannel,
} from '@/components/present/use-presenter-channel';
import { Button } from '@/components/ui/button';
import {
  type LiveMode,
  type LivePosition,
  pageIndexes,
  showsQuestions,
  showsSlides,
} from '@/lib/live-room';
import { type AudienceQr, type DeckSpeakers, toPlan } from '@/lib/speakers';
import { format, useLocale } from '@/lib/use-locale';
import { fetchSpeakers } from '@/lib/use-speakers';
import { cn } from '@/lib/utils';
import { createFrameBus } from './frame-bus';
import { FrameCanvas } from './frame-canvas';
import { withRevision } from './frame-header';
import { PersonalNotes, Questions } from './questions';
import { createRemoteStreamer } from './remote-streamer';
import type { FrameSource, StreamState } from './tab-streamer';
import { type LiveConnection, useLive } from './use-live';

type Session = { id: string; key: string; network?: string };
export type LiveStats = { audience: number; remotes: number; questions: number };
type Props = {
  slideId: string;
  title: string;
  pageCount: number;
  notes?: (string | undefined)[];
  state: PresenterState | null;
  onActive: (active: boolean) => void;
  onStats: (stats: LiveStats | null) => void;
};

const modes = ['qa', 'both', 'slides', 'remote'] as const;
const modeIcons: Record<LiveMode, ComponentType<{ className?: string }>> = {
  qa: MessageCircleQuestion,
  both: Presentation,
  slides: MonitorPlay,
  remote: Smartphone,
};

function position({
  index,
  pageCount,
  stepCount,
  stepIndex,
  blackout,
}: PresenterState): LivePosition {
  return { index, pageCount, stepCount, stepIndex, blackout };
}

function scriptOf(notes: (string | undefined)[] | undefined, pageCount: number) {
  return pageIndexes(pageCount).map((i) => notes?.[i]?.trim() ?? '');
}

function fingerprint(image: ArrayBuffer) {
  const bytes = new Uint8Array(image);
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 16777619);
  return hash >>> 0;
}

export function LivePanel({ slideId, title, pageCount, notes, state, onActive, onStats }: Props) {
  const [session, setSession] = useState<Session>();
  const [mode, setMode] = useState<LiveMode>('both');
  const [busy, setBusy] = useState(false);
  const [deck, setDeck] = useState<DeckSpeakers | null>(null);
  const [error, setError] = useState<string>();
  const t = useLocale();
  const sendRef = useRef<(message: PresenterCommand) => void>(() => {});
  const streamer = useMemo(() => createRemoteStreamer((message) => sendRef.current(message)), []);
  const channel = usePresenterChannel(slideId, (message) => streamer.receive(message));
  sendRef.current = channel.send;
  useEffect(() => () => streamer.stop(), [streamer]);

  useEffect(() => {
    let current = true;
    const refresh = () =>
      void fetchSpeakers(slideId).then((next) => {
        if (current) setDeck(next);
      });
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      window.removeEventListener('focus', refresh);
    };
  }, [slideId]);

  const start = async () => {
    if (!state || busy) return;
    void streamer.request();
    setBusy(true);
    setError(undefined);
    try {
      const plan = toPlan(await fetchSpeakers(slideId), pageCount);
      const response = await fetch('/api/live', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          slideId,
          title,
          mode,
          position: position(state),
          plan,
          script: scriptOf(notes, pageCount),
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        streamer.stop();
        setError(
          response.status === 401
            ? t.live.failedSignIn
            : response.status === 403
              ? t.live.failedOwner
              : response.status === 503
                ? t.live.failedUnavailable
                : t.live.failed,
        );
        return;
      }
      setSession(await response.json());
      onActive(true);
    } catch {
      streamer.stop();
      setError(t.live.failed);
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
          state={state}
          channel={channel}
          streamer={streamer}
          onStats={onStats}
          script={scriptOf(notes, pageCount)}
          audience={deck?.audience}
          stop={() => {
            streamer.stop();
            setSession(undefined);
            onActive(false);
          }}
        />
      ) : (
        <div className="flex min-h-full flex-col gap-4">
          <div>
            <h2 className="flex items-center gap-2 font-heading font-semibold">
              <Radio className="size-4" />
              {t.live.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t.live.intro}</p>
          </div>
          <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-2 border-0 p-0">
            <legend className="sr-only">{t.live.title}</legend>
            {modes.map((value) => (
              <ModeRadio
                key={value}
                name="live-mode"
                value={value}
                checked={mode === value}
                onSelect={() => setMode(value)}
              />
            ))}
          </fieldset>
          <SpeakerSummary deck={deck} pageCount={pageCount} slideId={slideId} />
          <div className="sticky -bottom-4 -mx-4 mt-auto -mb-4 space-y-2 border-t border-border bg-background/95 p-4 backdrop-blur">
            {error && (
              <p role="alert" className="text-xs leading-relaxed text-red-300">
                {error}
              </p>
            )}
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              {t.live.shareBefore}
            </p>
            <Button size="lg" className="w-full" disabled={!state || busy} onClick={start}>
              {state ? (busy ? t.live.starting : t.live.start) : t.presenter.notLinked}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function SpeakerSummary({
  deck,
  pageCount,
  slideId,
}: {
  deck: DeckSpeakers | null;
  pageCount: number;
  slideId: string;
}) {
  const t = useLocale().live;
  const plan = deck ? toPlan(deck, pageCount) : null;
  return (
    <section className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="flex items-center gap-2">
        <Users className="size-4 text-muted-foreground" />
        <h3 className="text-[13px] font-medium">{t.speakersTitle}</h3>
        <a
          href={`${import.meta.env.BASE_URL}s/${encodeURIComponent(slideId)}`}
          target="_blank"
          rel="noreferrer"
          className="ml-auto text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          {t.editSpeakers}
        </a>
      </div>
      {plan === null ? (
        <div aria-hidden className="h-6 w-2/3 animate-pulse rounded-full bg-muted" />
      ) : plan.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t.speakersNone}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {plan.map((speaker) => (
            <li
              key={speaker.name}
              className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs"
            >
              <span>{speaker.name}</span>
              <span className="text-muted-foreground tabular-nums">
                {format(t.speakerPages, { count: Object.keys(speaker.priorities).length })}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">{t.speakersHint}</p>
    </section>
  );
}

function Host({
  session,
  state,
  channel,
  streamer,
  stop,
  onStats,
  script,
  audience: qrStyle,
}: {
  session: Session;
  state: PresenterState | null;
  channel: ReturnType<typeof usePresenterChannel>;
  streamer: FrameSource;
  stop: () => void;
  onStats: (stats: LiveStats | null) => void;
  script: string[];
  audience?: AudienceQr;
}) {
  const strings = useLocale();
  const t = strings.live;
  const [tab, setTab] = useState<'audience' | 'presenters' | 'qa' | 'notes'>('audience');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const previewBus = useMemo(createFrameBus, []);
  const [hasPreview, setHasPreview] = useState(false);
  const lastSent = useRef(0);
  const lastPreview = useRef(0);
  const revisionRef = useRef(0);
  const publish = (image: ArrayBuffer) => {
    const print = fingerprint(image);
    if (print === lastSent.current) return false;
    lastSent.current = print;
    live.send(image);
    const now = performance.now();
    if (now - lastPreview.current >= 500) {
      lastPreview.current = now;
      previewBus.emit(new Blob([image.slice(4)], { type: 'image/jpeg' }));
      setHasPreview(true);
    }
    return true;
  };
  const publishRef = useRef(publish);
  publishRef.current = publish;
  const live = useLive(session.id, session.key, channel.send);
  const { view, send, ended } = live;
  const connected = !!view;
  const sharing = view && view.mode !== 'remote';
  const network = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? session.network
    : undefined;
  const link = new URL(`${import.meta.env.BASE_URL}live/${session.id}`, network || location.origin);
  if (qrStyle?.lang) link.searchParams.set('lang', qrStyle.lang);
  const url = link.href;
  const qr = view?.qr && sharing ? url : null;
  const liveMode = view?.mode;
  const scriptJson = JSON.stringify(script);
  const revision = view?.revision;
  revisionRef.current = revision ?? 0;
  const capturing =
    view &&
    !view.position?.blackout &&
    (view.remotes > 0 || (showsSlides(view.mode) && view.audience > 0));
  const where = state ? JSON.stringify(position(state)) : undefined;
  const spoken = view?.questions.find((q) => q.id === view.spotlight);
  const spokenText = spoken?.text;
  const spokenVotes = useRef(0);
  spokenVotes.current = spoken?.votes ?? 0;
  const votes = spoken?.votes;
  const openQuestions = view?.questions.filter((q) => !q.answered).length ?? 0;
  const audience = view?.audience;
  const remotes = view?.remotes;

  useEffect(() => {
    if (where && connected) send({ type: 'position', position: JSON.parse(where) });
  }, [where, connected, send]);

  useEffect(() => {
    if (audience === undefined || remotes === undefined) return onStats(null);
    onStats({ audience, remotes, questions: openQuestions });
  }, [audience, remotes, openQuestions, onStats]);
  useEffect(() => () => onStats(null), [onStats]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new viewer needs the current frame re-sent even if the picture is unchanged
  useEffect(() => {
    lastSent.current = 0;
    streamer.refresh();
  }, [audience, remotes, streamer]);

  useEffect(() => {
    if (!capturing) return;
    streamer.setSink((jpeg) => publishRef.current(withRevision(jpeg, revisionRef.current)));
    streamer.refresh();
    return () => streamer.setSink(null);
  }, [capturing, streamer]);

  useEffect(() => {
    streamer.setPace(audience !== undefined && audience > 25 ? 300 : 125);
  }, [audience, streamer]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the page changing is the trigger; frames captured before the new slide painted would carry the new revision
  useEffect(() => {
    streamer.hold(250);
  }, [revision, streamer]);

  useEffect(() => {
    if (connected) send({ type: 'script', script: JSON.parse(scriptJson) });
  }, [connected, scriptJson, send]);

  useEffect(() => {
    if (!qr) return;
    const show = () => channel.send({ type: 'qr', url: qr, style: qrStyle, mode: liveMode });
    show();
    const timer = setInterval(show, 4000);
    return () => {
      clearInterval(timer);
      channel.send({ type: 'qr', url: null });
    };
  }, [qr, channel, qrStyle, liveMode]);

  useEffect(
    () => live.laser.subscribe((point) => channel.send({ type: 'laser', point })),
    [live.laser, channel],
  );

  useEffect(() => {
    if (spokenText === undefined) return;
    const show = () =>
      channel.send({
        type: 'question',
        question: { text: spokenText, votes: spokenVotes.current },
      });
    show();
    const timer = setInterval(show, 4000);
    return () => {
      clearInterval(timer);
      channel.send({ type: 'question', question: null });
    };
  }, [spokenText, channel]);
  useEffect(() => {
    if (spokenText !== undefined && votes !== undefined)
      channel.send({ type: 'question', question: { text: spokenText, votes } });
  }, [votes, spokenText, channel]);

  useEffect(() => {
    const end = () => send({ type: 'end' });
    window.addEventListener('pagehide', end);
    return () => window.removeEventListener('pagehide', end);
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
  const activeTab =
    view.mode === 'remote' && tab === 'audience'
      ? 'presenters'
      : tab === 'qa' && !showsQuestions(view.mode)
        ? 'audience'
        : tab;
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
          <Smartphone className="ml-1 size-3.5" />
          {view.remotes}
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
      <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-1 rounded-lg border-0 bg-muted p-1">
        <legend className="sr-only">{t.title}</legend>
        {modes.map((mode) => (
          <ModeRadio
            key={mode}
            compact
            name="live-mode-switch"
            value={mode}
            checked={view.mode === mode}
            onSelect={() => {
              setTab(mode === 'remote' ? 'presenters' : 'audience');
              send({ type: 'mode', mode });
            }}
          />
        ))}
      </fieldset>
      {(view.mode !== 'qa' || view.remotes > 0) && <ShareStatus streamer={streamer} />}
      <nav className="flex flex-wrap gap-1 border-b border-border pb-2">
        {(['audience', 'qa', 'presenters', 'notes'] as const)
          .filter(
            (k) => !(k === 'qa' && !showsQuestions(view.mode)) && !(k === 'audience' && !sharing),
          )
          .map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={activeTab === k}
              className={cn(
                'inline-flex items-center rounded px-2 py-1.5 text-xs transition-colors',
                activeTab === k
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => setTab(k)}
            >
              {t[k]}
              {k === 'qa' && (
                <>
                  {' '}
                  <span
                    className={cn(
                      'ml-1 rounded-full px-1.5 text-[10.5px] tabular-nums',
                      openQuestions
                        ? 'bg-emerald-400/20 text-emerald-300'
                        : 'bg-muted-foreground/15',
                    )}
                  >
                    {openQuestions}
                  </span>
                </>
              )}
            </button>
          ))}
      </nav>
      {activeTab === 'audience' && sharing && (
        <div className="space-y-4">
          <div className="relative aspect-video overflow-hidden rounded-lg bg-black ring-1 ring-white/10">
            {view.position?.blackout ? (
              <div
                className={cn(
                  'absolute inset-0',
                  view.position.blackout === 'white' ? 'bg-white' : 'bg-black',
                )}
              />
            ) : hasPreview ? (
              <FrameCanvas bus={previewBus} label={t.preview} />
            ) : (
              <p className="absolute inset-0 grid place-items-center text-xs text-white/60">
                {view.audience + view.remotes > 0 ? t.waiting : t.noViewers}
              </p>
            )}
            <span className="absolute top-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-white/80 uppercase">
              {t.preview}
            </span>
          </div>
          <Invite url={url} label={t.audience} />
          <Button
            variant={view.qr ? 'secondary' : 'outline'}
            className="w-full"
            aria-pressed={!!view.qr}
            onClick={() => send({ type: 'qr', visible: !view.qr })}
          >
            {view.qr ? <EyeOff /> : <Eye />}
            {view.qr ? t.hideQr : t.showQr}
          </Button>
        </div>
      )}
      {activeTab === 'presenters' && <Presenters url={url} live={live} />}
      {activeTab === 'qa' && <Questions live={live} moderate />}
      {activeTab === 'notes' && <PersonalNotes live={live} />}
    </div>
  );
}

function ModeRadio({
  name,
  value,
  checked,
  compact = false,
  onSelect,
}: {
  name: string;
  value: LiveMode;
  checked: boolean;
  compact?: boolean;
  onSelect: () => void;
}) {
  const t = useLocale().live;
  const Icon = modeIcons[value];
  return (
    <label
      className={cn(
        'flex min-w-0 cursor-pointer transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/40',
        compact
          ? 'items-center gap-1.5 rounded-md px-2 py-1.5 text-xs'
          : 'flex-col items-start gap-1 rounded-lg border p-3 text-left',
        compact
          ? checked
            ? 'bg-background text-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground'
          : checked
            ? 'border-emerald-400/60 bg-emerald-400/10'
            : 'border-border hover:bg-muted/60',
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      <Icon
        className={cn(
          'shrink-0',
          compact ? 'size-3.5' : 'size-4',
          !compact && (checked ? 'text-emerald-300' : 'text-muted-foreground'),
        )}
      />
      <span className={cn(compact ? 'truncate' : 'text-[13px] font-medium')}>{t[value]}</span>
      {!compact && (
        <span className="text-[11.5px] leading-snug text-muted-foreground">
          {t[`${value}Hint`]}
        </span>
      )}
    </label>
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

function Presenters({ url, live }: { url: string; live: LiveConnection }) {
  const { live: t, common } = useLocale();
  const { view, send } = live;
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string>();
  const [page, setPage] = useState<number>();
  if (!view?.position) return null;
  const speakers = view.presenters ?? [];
  const speaker = speakers.find((p) => p.key === selected) ?? speakers.at(-1);
  const index = page ?? view.position.index;
  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">{t.privateLink}</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          send({ type: 'invite', name: name.trim() });
          setName('');
          setSelected(undefined);
        }}
      >
        <input
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-transparent px-3"
          placeholder={t.name}
          aria-label={t.name}
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          type="submit"
          aria-label={common.add}
          disabled={!name.trim() || speakers.some((s) => s.name === name.trim())}
        >
          <Plus />
          {common.add}
        </Button>
      </form>
      {speaker && (
        <>
          <div className="flex items-center gap-2">
            <select
              aria-label={t.presenters}
              value={speaker.key}
              onChange={(e) => setSelected(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2"
            >
              {speakers.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.devices > 0 ? '● ' : '○ '}
                  {p.name} · {p.devices}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="sm"
              aria-label={common.delete}
              onClick={() => send({ type: 'remove', key: speaker.key })}
            >
              <Trash2 />
            </Button>
          </div>
          <div className="flex gap-2 text-xs">
            <label className="min-w-0 flex-1 space-y-1">
              {t.page}
              <select
                className="block h-9 w-full rounded-md border border-border bg-background px-2"
                value={page ?? ''}
                onChange={(e) =>
                  setPage(e.target.value === '' ? undefined : Number(e.target.value))
                }
              >
                <option value="">
                  {t.current} · {view.position.index + 1}
                </option>
                {pageIndexes(view.position.pageCount).map((i) => (
                  <option key={i + 1} value={i}>
                    {i + 1} · {speaker.priorities[i] ?? 0}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex-1 space-y-1">
              {t.priority}
              <input
                type="number"
                min="0"
                max="99"
                className="block h-9 w-full rounded-md border border-border bg-transparent px-2"
                key={`${speaker.key}:${index}`}
                defaultValue={speaker.priorities[index] ?? 0}
                onChange={(e) => {
                  if (e.target.validity.valid)
                    send({
                      type: 'priority',
                      key: speaker.key,
                      page: index,
                      value: Number(e.target.value),
                    });
                }}
              />
            </label>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{t.priorityHint}</p>
          <Invite key={speaker.key} label={speaker.name} url={`${url}#key=${speaker.key}`} />
        </>
      )}
    </div>
  );
}

function ShareStatus({ streamer }: { streamer: FrameSource }) {
  const t = useLocale().live;
  const state = useSyncExternalStore(streamer.subscribe, streamer.getState);
  if (state === 'live')
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs text-emerald-300">
        <ScreenShare className="size-3.5" />
        {t.shareLive}
      </p>
    );
  if (state === 'asking')
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t.shareAsking}
      </p>
    );
  const message: Record<Exclude<StreamState, 'live' | 'asking'>, string> = {
    idle: t.shareAtMain,
    declined: t.shareDeclined,
    stopped: t.shareStopped,
    failed: t.shareFailed,
    unsupported: t.shareUnsupported,
  };
  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-amber-300/30 bg-amber-300/5 p-3 text-xs"
    >
      <p className="font-medium text-amber-200">{t.shareTitle}</p>
      <p className="leading-relaxed text-muted-foreground">{message[state]}</p>
      {state !== 'unsupported' && (
        <>
          <p className="leading-relaxed text-muted-foreground">{t.shareWhy}</p>
          <Button size="sm" onClick={() => void streamer.request()}>
            <ScreenShare />
            {t.shareFocus}
          </Button>
        </>
      )}
    </div>
  );
}
