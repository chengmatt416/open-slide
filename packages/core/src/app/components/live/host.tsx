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
import {
  type PresenterCommand,
  type PresenterState,
  usePresenterChannel,
} from '@/components/present/use-presenter-channel';
import { Button } from '@/components/ui/button';
import {
  LIVE_MODES,
  type LiveMode,
  type LivePosition,
  NAME_MAX,
  PRIORITY_MAX,
  pageIndexes,
  showsQuestions,
  showsSlides,
} from '@/lib/live-room';
import { type DeckSpeakers, toPlan } from '@/lib/speakers';
import { format, useLocale } from '@/lib/use-locale';
import { useDeckSpeakers } from '@/lib/use-speakers';
import { cn } from '@/lib/utils';
import { createFrameBus } from './frame-bus';
import { FrameCanvas } from './frame-canvas';
import { withRevision } from './frame-header';
import { Questions } from './questions';
import { createRemoteStreamer } from './remote-streamer';
import type { FrameSource, StreamState } from './tab-streamer';
import { type LiveConnection, useLive } from './use-live';

type Session = { id: string; key: string; network?: string };
export type LiveStats = { audience: number; remotes: number; questions: number };
type ToProjection = (message: PresenterCommand) => void;

const modeIcons: Record<LiveMode, ComponentType<{ className?: string }>> = {
  qa: MessageCircleQuestion,
  both: Presentation,
  slides: MonitorPlay,
  remote: Smartphone,
};

type Props = {
  slideId: string;
  title: string;
  pageCount: number;
  state: PresenterState | null;
  toProjection: ToProjection;
  onActive: (active: boolean) => void;
  onStats: (stats: LiveStats | null) => void;
};

export function LivePanel({
  slideId,
  title,
  pageCount,
  state,
  toProjection,
  onActive,
  onStats,
}: Props) {
  const [session, setSession] = useState<Session>();
  const [mode, setMode] = useState<LiveMode>('both');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const t = useLocale().live;
  const speakers = useDeckSpeakers(slideId);
  // The projection window owns the screen capture; this channel carries its
  // frames and capture state back to the panel.
  const sendRef = useRef<(message: PresenterCommand) => void>(() => {});
  const streamer = useMemo(() => createRemoteStreamer((message) => sendRef.current(message)), []);
  const channel = usePresenterChannel(slideId, (message) => streamer.receive(message));
  sendRef.current = channel.send;
  useEffect(() => () => streamer.stop(), [streamer]);
  useEffect(() => () => onActive(false), [onActive]);

  const start = async () => {
    if (busy) return;
    if (showsSlides(mode)) void streamer.request();
    setBusy(true);
    setError(false);
    try {
      const response = await fetch('/__live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slideId,
          title,
          mode,
          pageCount,
          plan: toPlan(speakers, pageCount),
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setSession(await response.json());
      onActive(true);
    } catch {
      streamer.stop();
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
          state={state}
          toProjection={toProjection}
          streamer={streamer}
          onStats={onStats}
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
              {t.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t.intro}</p>
          </div>
          <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-2 border-0 p-0">
            <legend className="sr-only">{t.title}</legend>
            {LIVE_MODES.map((value) => (
              <ModeRadio
                key={value}
                name="live-mode"
                value={value}
                checked={mode === value}
                onSelect={() => setMode(value)}
              />
            ))}
          </fieldset>
          <SpeakerSummary deck={speakers} pageCount={pageCount} slideId={slideId} />
          <div className="mt-auto space-y-2">
            {showsSlides(mode) && (
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">{t.shareBefore}</p>
            )}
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

function position({ index, pageCount, stepIndex, stepCount, blackout }: PresenterState) {
  return { index, pageCount, stepIndex, stepCount, blackout } satisfies LivePosition;
}

// Cheap identity for an encoded frame, so an unchanged slide isn't re-sent.
function fingerprint(image: ArrayBuffer) {
  const bytes = new Uint8Array(image);
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 16777619);
  return hash >>> 0;
}

function Host({
  session,
  state,
  toProjection,
  streamer,
  stop,
  onStats,
}: {
  session: Session;
  state: PresenterState | null;
  toProjection: ToProjection;
  streamer: FrameSource;
  stop: () => void;
  onStats: (stats: LiveStats | null) => void;
}) {
  const strings = useLocale();
  const t = strings.live;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [projectQr, setProjectQr] = useState(false);
  const [tab, setTab] = useState<'audience' | 'qa' | 'presenters'>('audience');
  const live = useLive(session.id, session.key, toProjection);
  const { view, send, ended } = live;
  const previewBus = useMemo(createFrameBus, []);
  const [hasPreview, setHasPreview] = useState(false);
  const lastSent = useRef(0);
  const lastPreview = useRef(0);
  const revisionRef = useRef(0);
  const publish = (image: ArrayBuffer) => {
    const print = fingerprint(image);
    if (print === lastSent.current) return;
    lastSent.current = print;
    send(image);
    const now = performance.now();
    if (now - lastPreview.current >= 500) {
      lastPreview.current = now;
      previewBus.emit(new Blob([image.slice(4)], { type: 'image/jpeg' }));
      setHasPreview(true);
    }
  };
  const publishRef = useRef(publish);
  publishRef.current = publish;
  // On localhost the copied link would only work on this machine, so prefer
  // the LAN address Vite reports when the dev server runs with --host.
  const network = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? session.network
    : undefined;
  const url = new URL(`${import.meta.env.BASE_URL}live/${session.id}`, network || location.origin)
    .href;
  const openQuestions = view?.questions.filter((q) => !q.answered).length ?? 0;
  const audience = view?.audience;
  const remotes = view?.remotes;
  const connected = !!view;
  const where = state ? JSON.stringify(position(state)) : undefined;
  const revision = view?.revision;
  revisionRef.current = revision ?? 0;
  const sharing = !!view && view.mode !== 'remote';
  const capturing =
    !!view &&
    !view.position?.blackout &&
    (view.remotes > 0 || (showsSlides(view.mode) && view.audience > 0));

  useEffect(() => {
    if (where && connected) send({ type: 'position', position: JSON.parse(where) });
  }, [where, connected, send]);

  useEffect(
    () => live.laser.subscribe((point) => toProjection({ type: 'laser', point })),
    [live.laser, toProjection],
  );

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
    if (audience === undefined || remotes === undefined) return onStats(null);
    onStats({ audience, remotes, questions: openQuestions });
  }, [audience, remotes, openQuestions, onStats]);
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
  const tabs = (['audience', 'qa', 'presenters'] as const).filter(
    (k) => !(k === 'audience' && !sharing) && !(k === 'qa' && !showsQuestions(view.mode)),
  );
  const activeTab = tabs.includes(tab) ? tab : tabs[0];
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
        {LIVE_MODES.map((value) => (
          <ModeRadio
            key={value}
            compact
            name="live-mode-switch"
            value={value}
            checked={view.mode === value}
            onSelect={() => {
              if (showsSlides(value)) void streamer.request();
              setProjectQr(false);
              send({ type: 'mode', mode: value });
            }}
          />
        ))}
      </fieldset>
      {(view.mode !== 'qa' || view.remotes > 0) && <ShareStatus streamer={streamer} />}
      <nav className="flex flex-wrap gap-1 border-b border-border pb-2">
        {tabs.map((k) => (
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
            {k === 'qa' && openQuestions > 0 && (
              <span className="ml-1.5 rounded-full bg-emerald-400/20 px-1.5 text-[10.5px] text-emerald-300 tabular-nums">
                {openQuestions}
              </span>
            )}
          </button>
        ))}
      </nav>
      {activeTab === 'audience' && (
        <div className="space-y-4">
          {showsSlides(view.mode) && (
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
          )}
          <Invite url={url} label={t.audience} />
          <Button variant="outline" className="w-full" onClick={() => setProjectQr(!projectQr)}>
            {projectQr ? <EyeOff /> : <Eye />}
            {projectQr ? t.hideQr : t.showQr}
          </Button>
        </div>
      )}
      {activeTab === 'qa' && <Questions live={live} moderate />}
      {activeTab === 'presenters' && <Presenters url={url} live={live} />}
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

function SpeakerSummary({
  deck,
  pageCount,
  slideId,
}: {
  deck: DeckSpeakers;
  pageCount: number;
  slideId: string;
}) {
  const t = useLocale().live;
  const plan = toPlan(deck, pageCount);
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
      {plan.length === 0 ? (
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

function Presenters({ url, live }: { url: string; live: LiveConnection }) {
  const { live: t, common } = useLocale();
  const { view, send } = live;
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string>();
  const [page, setPage] = useState<number>();
  const presenters = view?.presenters ?? [];
  const presenter = presenters.find((p) => p.key === selected) ?? presenters.at(-1);
  const clean = name.trim();
  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">{t.privateLink}</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!clean) return;
          send({ type: 'invite', name: clean });
          setName('');
          setSelected(undefined);
        }}
      >
        <input
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-transparent px-3"
          placeholder={t.name}
          aria-label={t.name}
          maxLength={NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" disabled={!clean || presenters.some((p) => p.name === clean)}>
          <Plus />
          {common.add}
        </Button>
      </form>
      {presenter && (
        <>
          <div className="flex items-center gap-2">
            <select
              aria-label={t.presenters}
              value={presenter.key}
              onChange={(e) => setSelected(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2"
            >
              {presenters.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.devices > 0 ? '● ' : '○ '}
                  {p.name} · {p.devices}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="sm"
              aria-label={format(t.removePresenter, { name: presenter.name })}
              onClick={() => send({ type: 'remove', key: presenter.key })}
            >
              <Trash2 />
            </Button>
          </div>
          {view?.position && (
            <PriorityEditor
              key={`priority:${presenter.key}`}
              position={view.position}
              priorities={presenter.priorities}
              page={page}
              onPage={setPage}
              onChange={(index, value) =>
                send({ type: 'priority', key: presenter.key, page: index, value })
              }
            />
          )}
          <Invite key={presenter.key} label={presenter.name} url={`${url}#key=${presenter.key}`} />
        </>
      )}
    </div>
  );
}

function PriorityEditor({
  position,
  priorities,
  page,
  onPage,
  onChange,
}: {
  position: LivePosition;
  priorities: Record<number, number>;
  page: number | undefined;
  onPage: (page: number | undefined) => void;
  onChange: (page: number, value: number) => void;
}) {
  const t = useLocale().live;
  const index = page ?? position.index;
  return (
    <>
      <div className="flex gap-2 text-xs">
        <label className="min-w-0 flex-1 space-y-1">
          {t.page}
          <select
            className="block h-9 w-full rounded-md border border-border bg-background px-2"
            value={page ?? ''}
            onChange={(e) => onPage(e.target.value === '' ? undefined : Number(e.target.value))}
          >
            <option value="">
              {t.current} · {position.index + 1}
            </option>
            {pageIndexes(position.pageCount).map((i) => (
              <option key={i} value={i}>
                {i + 1} · {priorities[i] ?? 0}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 space-y-1">
          {t.priority}
          <input
            type="number"
            min="0"
            max={PRIORITY_MAX}
            className="block h-9 w-full rounded-md border border-border bg-transparent px-2"
            key={index}
            defaultValue={priorities[index] ?? 0}
            onChange={(e) => {
              if (e.target.value !== '' && e.target.validity.valid)
                onChange(index, Number(e.target.value));
            }}
          />
        </label>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{t.priorityHint}</p>
    </>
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
