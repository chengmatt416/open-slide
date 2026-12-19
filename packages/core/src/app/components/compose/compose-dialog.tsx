import {
  ArrowLeft,
  BarChart3,
  Blocks,
  BookOpen,
  CalendarDays,
  Check,
  FileText,
  FlaskConical,
  GraduationCap,
  Loader2,
  type LucideIcon,
  Map as MapIcon,
  Mic,
  Palette,
  PenLine,
  Play,
  Rocket,
  Siren,
  Sparkles,
  Square,
  Users,
  X,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  type ComposeStatus,
  type CreateDeckParams,
  fetchComposeStatus,
} from '@/lib/compose/client';
import { type ComposeSettings, composeDeck } from '@/lib/compose/compose';
import { splitOutline } from '@/lib/compose/markdown';
import { type ComposeMotion, DEFAULT_MOTION } from '@/lib/compose/motion';
import {
  type ComposeLength,
  type ComposeLocale,
  copyBook,
  STORYLINE_GROUPS,
  STORYLINES,
  type StorylineId,
  storyline,
  storylineOutline,
} from '@/lib/compose/storylines';
import { COMPOSE_THEMES, DEFAULT_THEME_ID } from '@/lib/compose/themes';
import { LOCALE_OPTIONS } from '@/lib/locale-store';
import { MOTION_STYLE_IDS, MOTION_STYLES, type MotionStyleId } from '@/lib/motion/styles';
import type { SlideDeck, SlidePage } from '@/lib/sdk';
import { useIsMobile } from '@/lib/use-is-mobile';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { type DraftCard, draftCards, OutlineEditor, SyntaxHelp } from './outline-editor';
import { PagePreview } from './page-preview';
import { WriteForMe } from './write-for-me';

type Step = 'useCase' | 'details' | 'look' | 'motion' | 'start' | 'outline';
type UseCase = StorylineId | 'blank';

const ICONS: Record<string, LucideIcon> = {
  rocket: Rocket,
  sparkles: Sparkles,
  chart: BarChart3,
  file: FileText,
  graduation: GraduationCap,
  flask: FlaskConical,
  book: BookOpen,
  users: Users,
  mic: Mic,
  palette: Palette,
  calendar: CalendarDays,
  blocks: Blocks,
  siren: Siren,
  map: MapIcon,
};

const LENGTHS: ComposeLength[] = ['short', 'standard', 'long'];

export function ComposeDialog({
  open,
  onOpenChange,
  onCreateSlide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateSlide: (params: CreateDeckParams) => Promise<string>;
}) {
  const phone = useIsMobile();
  const [session, setSession] = useState(0);
  useEffect(() => {
    if (open) setSession((s) => s + 1);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        data-compose-dialog
        className={cn(
          'flex flex-col gap-0 overflow-hidden p-0',
          phone
            ? 'top-0 left-0 h-dvh w-screen max-w-none translate-x-0 translate-y-0 rounded-none border-0 bg-background backdrop-blur-none sm:max-w-none'
            : 'h-[min(780px,calc(100dvh-48px))] w-[min(1120px,calc(100vw-48px))] max-w-none bg-background backdrop-blur-none sm:max-w-none',
        )}
      >
        <Composer
          key={session}
          phone={phone}
          onClose={() => onOpenChange(false)}
          onCreateSlide={onCreateSlide}
        />
      </DialogContent>
    </Dialog>
  );
}

function toDeck(composed: ReturnType<typeof composeDeck>, title: string): SlideDeck {
  return {
    id: 'compose-preview',
    meta: { id: 'compose-preview', title, createdAt: '' },
    ...composed,
  };
}

function Composer({
  phone,
  onClose,
  onCreateSlide,
}: {
  phone: boolean;
  onClose: () => void;
  onCreateSlide: (params: CreateDeckParams) => Promise<string>;
}) {
  const t = useLocale();
  const tc = t.compose;
  const navigate = useNavigate();
  const uiBook = copyBook(t.id);
  const [step, setStep] = useState<Step>('useCase');
  const [useCase, setUseCase] = useState<UseCase>('pitch');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState('');
  const [length, setLength] = useState<ComposeLength>('standard');
  const [locale, setLocale] = useState<ComposeLocale>(t.id as ComposeLocale);
  const [theme, setTheme] = useState(DEFAULT_THEME_ID);
  const [motion, setMotion] = useState<ComposeMotion>(DEFAULT_MOTION);
  const touched = useRef({ theme: false, motion: false });
  const [cards, setCards] = useState<DraftCard[] | null>(null);
  const seeded = useRef('');
  const [writeOpen, setWriteOpen] = useState(false);
  const [showPreviews, setShowPreviews] = useState(false);
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState<ComposeStatus>({ ai: false, limit: 0, remaining: 0 });

  useEffect(() => {
    void fetchComposeStatus().then(setStatus);
  }, []);

  const line = storyline(useCase);
  const settings: ComposeSettings = useMemo(
    () => ({ useCase, theme, motion, length, locale }),
    [useCase, theme, motion, length, locale],
  );
  const details = useMemo(
    () => ({
      title: title.trim(),
      subtitle: subtitle.trim() || undefined,
      author: author.trim() || undefined,
    }),
    [title, subtitle, author],
  );
  const shownTitle =
    details.title ||
    (line ? copyBook(locale).storylines[line.id].name : copyBook(locale).blank.name);
  const outline = useMemo(
    () => storylineOutline(useCase, locale, length, { ...details, title: shownTitle }),
    [useCase, locale, length, details, shownTitle],
  );
  const sampleDeck = useMemo(
    () =>
      toDeck(
        composeDeck(
          settings,
          outline.map((markdown, i) => ({ markdown, sample: i > 0 })),
        ),
        shownTitle,
      ),
    [settings, outline, shownTitle],
  );
  const highlights = useMemo(() => highlightPages(sampleDeck.pages), [sampleDeck]);

  const order: Step[] = phone
    ? ['useCase', 'details', 'look', 'motion', 'outline']
    : ['useCase', 'details', 'look', 'motion', step === 'outline' ? 'outline' : 'start'];
  const position = order.indexOf(step);
  const go = (to: Step) => setStep(to);
  const back = () => {
    if (step === 'outline' && !phone) return go('start');
    go(order[Math.max(0, position - 1)]);
  };

  const seedSignature = `${useCase}|${locale}|${length}|${outline[0]}`;
  const openOutline = useCallback(() => {
    const pristine = !cards || cards.every((c) => !c.dirty);
    if (pristine && seeded.current !== seedSignature) {
      setCards(draftCards(outline, 1));
      seeded.current = seedSignature;
    }
    setStep('outline');
  }, [cards, outline, seedSignature]);

  const next = () => {
    if (step === 'details' && !details.title) return;
    const to = order[position + 1];
    if (to === 'outline') openOutline();
    else if (to) go(to);
  };

  const pickUseCase = (id: UseCase) => {
    setUseCase(id);
    const picked = storyline(id);
    if (!touched.current.theme) setTheme(picked?.theme ?? DEFAULT_THEME_ID);
    if (!touched.current.motion)
      setMotion((m) => ({ ...m, style: picked?.motion ?? DEFAULT_MOTION.style }));
    go('details');
  };

  const create = async (withOutline: boolean) => {
    if (!details.title) {
      go('details');
      toast.error(tc.titleRequired);
      return;
    }
    setCreating(true);
    try {
      const id = await onCreateSlide({
        ...details,
        compose: settings,
        cards:
          withOutline && cards
            ? cards
                .filter((c) => c.markdown?.trim())
                .map((c) => ({ markdown: c.markdown as string, sample: c.sample }))
            : undefined,
      });
      toast.success(tc.created);
      onClose();
      navigate(`/s/${encodeURIComponent(id)}`);
    } catch (err) {
      toast.error(tc.createFailed, { description: (err as Error).message });
      setCreating(false);
    }
  };

  const onDrafted = (markdown: string) => {
    const previous = cards;
    setCards(draftCards(splitOutline(markdown)).map((c) => ({ ...c, dirty: true })));
    setWriteOpen(false);
    setStep('outline');
    toast.success(tc.draftDone, {
      action: previous ? { label: tc.undo, onClick: () => setCards(previous) } : undefined,
    });
  };

  const stepTitle: Record<Step, string> = {
    useCase: tc.stepUseCase,
    details: tc.stepDetails,
    look: tc.stepLook,
    motion: tc.stepMotion,
    start: tc.stepStart,
    outline: tc.stepOutline,
  };

  const primary: ReactNode =
    step === 'useCase' ? null : step === 'outline' ? (
      <Button
        variant="brand"
        size={phone ? 'lg' : 'default'}
        onClick={() => void create(true)}
        disabled={creating}
        className={cn(phone && 'h-12 w-full text-[15px]')}
        data-compose-create
      >
        {creating && <Loader2 className="size-4 animate-spin" />}
        {creating ? tc.creating : tc.create}
      </Button>
    ) : step === 'start' ? null : (
      <Button
        variant="brand"
        size={phone ? 'lg' : 'default'}
        onClick={next}
        disabled={step === 'details' && !details.title}
        className={cn(phone && 'h-12 w-full text-[15px]')}
        data-compose-next
      >
        {tc.next}
      </Button>
    );

  return (
    <div className="flex h-full min-h-0 flex-col" data-compose-step={step}>
      <header
        className={cn(
          'flex shrink-0 items-center gap-2 border-b border-hairline',
          phone ? 'h-14 px-2 pt-[env(safe-area-inset-top)] box-content' : 'h-14 px-5',
        )}
      >
        {phone && position > 0 ? (
          <Button variant="ghost" size="icon" onClick={back} aria-label={tc.back}>
            <ArrowLeft className="size-5" />
          </Button>
        ) : phone ? (
          <span className="w-9" />
        ) : null}
        <div className={cn('min-w-0 flex-1', phone && 'text-center')}>
          <DialogTitle className="truncate text-[15px] font-semibold tracking-tight">
            {stepTitle[step]}
          </DialogTitle>
          <p className="text-[11.5px] text-muted-foreground">
            {format(tc.stepOf, { n: Math.min(position, 4) + 1, total: 5 })}
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={tc.close}>
          <X className={phone ? 'size-5' : 'size-4'} />
        </Button>
      </header>
      <Progress value={Math.min(position, 4)} />

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-compose-body>
        <div
          className={cn(
            'mx-auto w-full',
            phone ? 'px-4 pt-4 pb-6' : 'max-w-[1040px] px-6 pt-5 pb-8',
          )}
        >
          {step === 'useCase' && (
            <UseCaseStep book={uiBook} selected={useCase} onPick={pickUseCase} phone={phone} />
          )}
          {step === 'details' && (
            <DetailsStep
              phone={phone}
              deck={sampleDeck}
              placeholders={{
                subtitle: line
                  ? copyBook(locale).storylines[line.id].subtitle
                  : copyBook(locale).blank.subtitle,
              }}
              values={{ title, subtitle, author, length, locale }}
              counts={LENGTHS.map(
                (l) => storylineOutline(useCase, locale, l, { title: 'x' }).length,
              )}
              showLength={Boolean(line)}
              onChange={(patch) => {
                if (patch.title !== undefined) setTitle(patch.title);
                if (patch.subtitle !== undefined) setSubtitle(patch.subtitle);
                if (patch.author !== undefined) setAuthor(patch.author);
                if (patch.length) setLength(patch.length);
                if (patch.locale) setLocale(patch.locale);
              }}
              onSubmit={next}
            />
          )}
          {step === 'look' && (
            <LookStep
              phone={phone}
              settings={settings}
              deck={sampleDeck}
              highlights={highlights}
              cover={outline[0]}
              title={shownTitle}
              suggested={line?.theme ?? DEFAULT_THEME_ID}
              onPick={(id) => {
                touched.current.theme = true;
                setTheme(id);
              }}
            />
          )}
          {step === 'motion' && (
            <MotionStep
              phone={phone}
              deck={sampleDeck}
              highlights={highlights}
              motion={motion}
              suggested={line?.motion ?? 'editorial'}
              onChange={(m) => {
                touched.current.motion = true;
                setMotion(m);
              }}
            />
          )}
          {step === 'start' && (
            <StartStep
              ai={status.ai}
              creating={creating}
              onOutline={openOutline}
              onEdit={() => void create(false)}
              onWrite={() => {
                openOutline();
                setWriteOpen(true);
              }}
            />
          )}
          {step === 'outline' && cards && (
            <OutlineStep
              phone={phone}
              cards={cards}
              onChange={setCards}
              settings={settings}
              title={shownTitle}
              showPreviews={!phone || showPreviews}
              toolbar={
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-1">
                    {status.ai && !writeOpen && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setWriteOpen(true)}
                        data-write-open
                      >
                        <Sparkles className="size-3.5 text-brand" />
                        {tc.writeForMe}
                      </Button>
                    )}
                    <span className="flex-1" />
                    {phone && (
                      <Button
                        variant={showPreviews ? 'default' : 'ghost'}
                        size="sm"
                        aria-pressed={showPreviews}
                        onClick={() => setShowPreviews((v) => !v)}
                      >
                        {tc.preview}
                      </Button>
                    )}
                    <SyntaxHelp />
                  </div>
                  {writeOpen && (
                    <WriteForMe
                      status={status}
                      settings={settings}
                      details={{ ...details, title: shownTitle }}
                      compact={phone}
                      onDrafted={onDrafted}
                      onCancel={() => setWriteOpen(false)}
                    />
                  )}
                </div>
              }
            />
          )}
        </div>
      </div>

      {(primary || (!phone && position > 0)) && (
        <footer
          className={cn(
            'flex shrink-0 items-center gap-2 border-t border-hairline',
            phone ? 'px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]' : 'h-16 px-5',
          )}
        >
          {!phone && position > 0 && (
            <Button variant="ghost" onClick={back}>
              {tc.back}
            </Button>
          )}
          <span className="flex-1" />
          {primary}
        </footer>
      )}
    </div>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div className="flex shrink-0 gap-1 px-4 pt-2 pb-0.5" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className={cn(
            'h-[3px] flex-1 rounded-full transition-colors duration-300',
            i <= value ? 'bg-brand' : 'bg-foreground/10',
          )}
        />
      ))}
    </div>
  );
}

function highlightPages(pages: SlidePage[]): number[] {
  const find = (layouts: string[], skip: number[]) =>
    pages.findIndex((p, i) => !skip.includes(i) && layouts.includes(p.layout ?? ''));
  const content = find(['cards-grid', 'headline-bullets', 'split-columns', 'timeline'], [0]);
  const accent = find(['big-stat', 'quote', 'statement', 'timeline', 'cards-grid'], [0, content]);
  return [0, content, accent].filter((i, n, all) => i >= 0 && all.indexOf(i) === n);
}

function UseCaseStep({
  book,
  selected,
  onPick,
  phone,
}: {
  book: ReturnType<typeof copyBook>;
  selected: UseCase;
  onPick: (id: UseCase) => void;
  phone: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      {STORYLINE_GROUPS.map((group) => (
        <section key={group} className="flex flex-col gap-2.5">
          <h3 className="text-[11.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
            {book.groups[group]}
          </h3>
          <div className={cn('grid gap-2', phone ? 'grid-cols-1' : 'grid-cols-4')}>
            {STORYLINES.filter((s) => s.group === group).map((s) => (
              <ChoiceCard
                key={s.id}
                icon={ICONS[s.icon] ?? FileText}
                name={book.storylines[s.id].name}
                description={book.storylines[s.id].desc}
                selected={selected === s.id}
                onClick={() => onPick(s.id)}
                phone={phone}
                data={s.id}
              />
            ))}
          </div>
        </section>
      ))}
      <section className="flex flex-col gap-2.5">
        <div className={cn('grid gap-2', phone ? 'grid-cols-1' : 'grid-cols-4')}>
          <ChoiceCard
            icon={PenLine}
            name={book.blank.name}
            description={book.blank.desc}
            selected={selected === 'blank'}
            onClick={() => onPick('blank')}
            phone={phone}
            data="blank"
          />
        </div>
      </section>
    </div>
  );
}

function ChoiceCard({
  icon: Icon,
  name,
  description,
  selected,
  onClick,
  phone,
  data,
}: {
  icon: LucideIcon;
  name: string;
  description: string;
  selected: boolean;
  onClick: () => void;
  phone: boolean;
  data: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-use-case={data}
      aria-pressed={selected}
      className={cn(
        'flex gap-3 rounded-[9px] bg-background text-left shadow-[0_0_0_1px_var(--color-hairline)] transition-[box-shadow,background-color,scale] duration-150 select-none active:scale-[0.985] [touch-action:manipulation] [@media(hover:hover)]:hover:bg-foreground/[0.025]',
        phone ? 'items-center p-3.5' : 'flex-col p-3.5',
        selected && 'shadow-[0_0_0_1.5px_var(--color-brand)]',
      )}
    >
      <span
        className={cn(
          'flex shrink-0 items-center justify-center rounded-[7px]',
          phone ? 'size-10' : 'size-8',
          selected ? 'bg-brand text-brand-foreground' : 'bg-foreground/[0.06] text-foreground/80',
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold tracking-tight">{name}</span>
        <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">
          {description}
        </span>
      </span>
    </button>
  );
}

type DetailValues = {
  title: string;
  subtitle: string;
  author: string;
  length: ComposeLength;
  locale: ComposeLocale;
};

function DetailsStep({
  phone,
  deck,
  values,
  placeholders,
  counts,
  showLength,
  onChange,
  onSubmit,
}: {
  phone: boolean;
  deck: SlideDeck;
  values: DetailValues;
  placeholders: { subtitle: string };
  counts: number[];
  showLength: boolean;
  onChange: (patch: Partial<DetailValues>) => void;
  onSubmit: () => void;
}) {
  const t = useLocale();
  const tc = t.compose;
  const field =
    'h-11 w-full rounded-[8px] bg-background px-3 outline-none shadow-[0_0_0_1px_var(--color-hairline)] placeholder:text-muted-foreground focus:shadow-[0_0_0_1.5px_var(--color-brand)]';
  const form = (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <Field label={tc.titleLabel}>
        <input
          // biome-ignore lint/a11y/noAutofocus: the title is the only required field on this step; phones skip it so the keyboard doesn't cover the preview
          autoFocus={!phone}
          value={values.title}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder={tc.titlePlaceholder}
          enterKeyHint="next"
          maxLength={200}
          className={cn(field, 'text-[16px] font-medium')}
          data-compose-title
        />
      </Field>
      <Field label={tc.subtitleLabel} hint={tc.optional}>
        <input
          value={values.subtitle}
          onChange={(e) => onChange({ subtitle: e.target.value })}
          placeholder={placeholders.subtitle}
          maxLength={300}
          className={cn(field, 'text-[16px]')}
        />
      </Field>
      <Field label={tc.authorLabel} hint={tc.optional}>
        <input
          value={values.author}
          onChange={(e) => onChange({ author: e.target.value })}
          placeholder={tc.authorPlaceholder}
          autoComplete="name"
          maxLength={200}
          className={cn(field, 'text-[16px]')}
        />
      </Field>
      {showLength && (
        <Field label={tc.lengthLabel}>
          <Segmented
            value={values.length}
            options={LENGTHS.map((l, i) => ({
              value: l,
              label: tc.lengths[l],
              detail: format(tc.slideCount, { count: counts[i] }),
            }))}
            onChange={(length) => onChange({ length })}
          />
        </Field>
      )}
      <Field label={tc.languageLabel}>
        <select
          value={values.locale}
          onChange={(e) => onChange({ locale: e.target.value as ComposeLocale })}
          className={cn(field, 'appearance-none text-[16px]')}
        >
          {LOCALE_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
      <button type="submit" hidden />
    </form>
  );
  if (phone)
    return (
      <div className="flex flex-col gap-5">
        <Framed>
          <PagePreview deck={deck} index={0} />
        </Framed>
        {form}
      </div>
    );
  return (
    <div className="grid grid-cols-[minmax(0,380px)_minmax(0,1fr)] gap-8">
      {form}
      <div className="flex flex-col gap-3">
        <Framed>
          <PagePreview deck={deck} index={0} />
        </Framed>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as a child
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline gap-1.5 text-[12.5px] font-medium">
        {label}
        {hint && <span className="text-[11.5px] font-normal text-muted-foreground">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; detail?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      className="grid gap-1 rounded-[9px] bg-foreground/[0.05] p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled as one row of buttons
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex min-h-9 flex-col items-center justify-center rounded-[6px] px-2 py-1 text-[13px] font-medium transition-[background-color,box-shadow] duration-150 select-none [touch-action:manipulation]',
            o.value === value
              ? 'bg-background text-foreground shadow-[0_1px_2px_oklch(0_0_0/0.12),0_0_0_0.5px_oklch(0_0_0/0.08)]'
              : 'text-muted-foreground',
          )}
        >
          {o.label}
          {o.detail && (
            <span className="text-[11px] font-normal text-muted-foreground">{o.detail}</span>
          )}
        </button>
      ))}
    </div>
  );
}

function Framed({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-[8px] shadow-[0_0_0_1px_var(--color-hairline),0_8px_24px_-12px_oklch(0_0_0/0.25)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

const STILL = { style: 'none', pacing: 'balanced', reveal: 'auto' } as const;

function LookStep({
  phone,
  settings,
  deck,
  highlights,
  cover,
  title,
  suggested,
  onPick,
}: {
  phone: boolean;
  settings: ComposeSettings;
  deck: SlideDeck;
  highlights: number[];
  cover: string;
  title: string;
  suggested: string;
  onPick: (id: string) => void;
}) {
  const t = useLocale();
  const { useCase, length, locale } = settings;
  const covers = useMemo(
    () =>
      Object.fromEntries(
        COMPOSE_THEMES.map((theme) => [
          theme.id,
          toDeck(
            composeDeck({ useCase, length, locale, theme: theme.id, motion: STILL }, [
              { markdown: cover },
            ]),
            title,
          ),
        ]),
      ),
    [cover, title, useCase, length, locale],
  );
  const [main, ...rest] = highlights;
  return (
    <div className={cn('flex flex-col', phone ? 'gap-4' : 'gap-6')}>
      <div
        className={cn(
          'grid gap-3',
          phone ? 'grid-cols-1' : 'grid-cols-[minmax(0,2fr)_minmax(0,1fr)]',
        )}
      >
        <Framed>
          <PagePreview deck={deck} index={main} />
        </Framed>
        {!phone && rest.length > 0 && (
          <div className="flex flex-col gap-3">
            {rest.map((i) => (
              <Framed key={i}>
                <PagePreview deck={deck} index={i} />
              </Framed>
            ))}
          </div>
        )}
      </div>
      <div
        role="radiogroup"
        aria-label={t.compose.stepLook}
        className={cn('grid gap-3', phone ? 'grid-cols-2' : 'grid-cols-4')}
      >
        {COMPOSE_THEMES.map((theme) => (
          // biome-ignore lint/a11y/useSemanticElements: a card with a live preview, not a bare radio input
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={settings.theme === theme.id}
            onClick={() => onPick(theme.id)}
            data-theme-option={theme.id}
            className="group/theme flex flex-col gap-1.5 text-left select-none [touch-action:manipulation]"
          >
            <span
              className={cn(
                'relative block overflow-hidden rounded-[7px] shadow-[0_0_0_1px_var(--color-hairline)] transition-[box-shadow,scale] duration-150 group-active/theme:scale-[0.98]',
                settings.theme === theme.id && 'shadow-[0_0_0_2px_var(--color-brand)]',
              )}
            >
              <PagePreview deck={covers[theme.id]} index={0} />
              {settings.theme === theme.id && (
                <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </span>
            <span className="flex items-center gap-1.5 px-0.5 text-[12.5px] font-medium">
              <span className="flex -space-x-1">
                {[theme.design.palette.bg, theme.design.palette.accent].map((c) => (
                  <span
                    key={c}
                    className="size-2.5 rounded-full shadow-[0_0_0_1px_oklch(0_0_0/0.15)]"
                    style={{ background: c }}
                  />
                ))}
              </span>
              {theme.name}
              {theme.id === suggested && (
                <span className="ml-auto text-[10.5px] font-normal text-muted-foreground">
                  {t.compose.suggested}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MotionStep({
  phone,
  deck,
  highlights,
  motion,
  suggested,
  onChange,
}: {
  phone: boolean;
  deck: SlideDeck;
  highlights: number[];
  motion: ComposeMotion;
  suggested: MotionStyleId;
  onChange: (motion: ComposeMotion) => void;
}) {
  const t = useLocale();
  const tm = t.motion;
  const [play, setPlay] = useState(0);
  const [playing, setPlaying] = useState(false);
  const shown = phone
    ? [highlights[1] ?? 0]
    : [0, highlights[1] ?? 0].filter((i, n, all) => all.indexOf(i) === n);
  const done = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every change of style, pace or build replays the preview
  useEffect(() => {
    if (motion.style === 'none') {
      setPlaying(false);
      return;
    }
    done.current = 0;
    setPlaying(true);
    setPlay((p) => p + 1);
  }, [motion.style, motion.pacing, motion.reveal]);

  const options: {
    id: MotionStyleId | 'none';
    name: string;
    description: string;
    detail?: string;
  }[] = [
    { id: 'none', name: t.compose.stillName, description: t.compose.stillDescription },
    ...MOTION_STYLE_IDS.map((id) => ({
      id,
      name: tm.styles[id].name,
      description: tm.styles[id].description,
      detail: tm.transitionNames[MOTION_STYLES[id].transition],
    })),
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="relative">
        <div className={cn('grid gap-3', shown.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
          {shown.map((i) => (
            <Framed key={i}>
              <PagePreview
                deck={deck}
                index={i}
                play={play}
                onPlayed={() => {
                  done.current += 1;
                  if (done.current >= shown.length) setPlaying(false);
                }}
              />
            </Framed>
          ))}
        </div>
        {motion.style !== 'none' && (
          <Button
            variant="outline"
            size="sm"
            className="absolute right-2 bottom-2 bg-background/90"
            onClick={() => {
              done.current = 0;
              setPlaying(true);
              setPlay((p) => p + 1);
            }}
            data-motion-replay
          >
            {playing ? (
              <Square className="size-3 fill-current" />
            ) : (
              <Play className="size-3 fill-current" />
            )}
            {tm.preview}
          </Button>
        )}
      </div>
      <div
        role="radiogroup"
        aria-label={t.compose.stepMotion}
        className={cn('grid gap-2', phone ? 'grid-cols-2' : 'grid-cols-3')}
      >
        {options.map((o) => (
          // biome-ignore lint/a11y/useSemanticElements: a selectable card with a name and a description
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={motion.style === o.id}
            onClick={() => onChange({ ...motion, style: o.id })}
            data-motion-option={o.id}
            className={cn(
              'flex flex-col gap-0.5 rounded-[8px] bg-background p-3 text-left shadow-[0_0_0_1px_var(--color-hairline)] transition-[box-shadow,scale] duration-150 select-none active:scale-[0.985] [touch-action:manipulation]',
              motion.style === o.id && 'shadow-[0_0_0_1.5px_var(--color-brand)]',
            )}
          >
            <span className="flex items-center gap-1.5 text-[13.5px] font-semibold tracking-tight">
              {o.name}
              {o.id === suggested && (
                <span className="rounded-[3px] bg-brand px-1 py-px text-[9.5px] font-medium tracking-[0.04em] text-brand-foreground uppercase">
                  {t.compose.suggested}
                </span>
              )}
            </span>
            <span className="text-[12px] leading-snug text-muted-foreground">{o.description}</span>
            {o.detail && !phone && (
              <span className="mt-1 text-[11px] text-foreground/60">{o.detail}</span>
            )}
          </button>
        ))}
      </div>
      {motion.style !== 'none' && (
        <div className={cn('grid gap-4', phone ? 'grid-cols-1' : 'grid-cols-2')}>
          <Field label={tm.pace}>
            <Segmented
              value={motion.pacing}
              options={(['relaxed', 'balanced', 'brisk'] as const).map((p) => ({
                value: p,
                label: tm.paces[p],
              }))}
              onChange={(pacing) => onChange({ ...motion, pacing })}
            />
          </Field>
          <Field label={tm.build} hint={tm.buildHint}>
            <Segmented
              value={motion.reveal}
              options={(['auto', 'click'] as const).map((r) => ({ value: r, label: tm.builds[r] }))}
              onChange={(reveal) => onChange({ ...motion, reveal })}
            />
          </Field>
        </div>
      )}
    </div>
  );
}

function StartStep({
  ai,
  creating,
  onOutline,
  onEdit,
  onWrite,
}: {
  ai: boolean;
  creating: boolean;
  onOutline: () => void;
  onEdit: () => void;
  onWrite: () => void;
}) {
  const tc = useLocale().compose;
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-4 pt-6">
      <div className="grid grid-cols-2 gap-4">
        <StartCard
          icon={FileText}
          title={tc.startOutline}
          description={tc.startOutlineDescription}
          onClick={onOutline}
          disabled={creating}
          data="outline"
        />
        <StartCard
          icon={creating ? Loader2 : PenLine}
          spin={creating}
          title={tc.startEditing}
          description={tc.startEditingDescription}
          onClick={onEdit}
          disabled={creating}
          data="edit"
        />
      </div>
      {ai && (
        <button
          type="button"
          onClick={onWrite}
          disabled={creating}
          data-start="write"
          className="flex items-center gap-3 rounded-[10px] bg-brand-soft/60 p-4 text-left shadow-[0_0_0_1px_var(--color-hairline)] transition-[box-shadow] duration-150 hover:shadow-[0_0_0_1.5px_var(--color-brand)]"
        >
          <span className="flex size-9 items-center justify-center rounded-[8px] bg-brand text-brand-foreground">
            <Sparkles className="size-4" />
          </span>
          <span>
            <span className="block text-[14px] font-semibold">{tc.writeForMe}</span>
            <span className="block text-[12.5px] text-muted-foreground">{tc.draftPrivacy}</span>
          </span>
        </button>
      )}
    </div>
  );
}

function StartCard({
  icon: Icon,
  spin,
  title,
  description,
  onClick,
  disabled,
  data,
}: {
  icon: LucideIcon;
  spin?: boolean;
  title: string;
  description: string;
  onClick: () => void;
  disabled: boolean;
  data: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-start={data}
      className="flex flex-col gap-3 rounded-[12px] bg-background p-5 text-left shadow-[0_0_0_1px_var(--color-hairline)] transition-[box-shadow,scale] duration-150 hover:shadow-[0_0_0_1.5px_var(--color-brand)] active:scale-[0.99] disabled:opacity-60"
    >
      <span className="flex size-10 items-center justify-center rounded-[9px] bg-foreground/[0.06]">
        <Icon className={cn('size-5', spin && 'animate-spin')} />
      </span>
      <span>
        <span className="block text-[16px] font-semibold tracking-tight">{title}</span>
        <span className="mt-1 block text-[13px] leading-snug text-muted-foreground">
          {description}
        </span>
      </span>
    </button>
  );
}

function OutlineStep({
  phone,
  cards,
  onChange,
  settings,
  title,
  showPreviews,
  toolbar,
}: {
  phone: boolean;
  cards: DraftCard[];
  onChange: (cards: DraftCard[]) => void;
  settings: ComposeSettings;
  title: string;
  showPreviews: boolean;
  toolbar: ReactNode;
}) {
  const decks = usePreviewDecks(settings, cards, title);
  return (
    <OutlineEditor
      cards={cards}
      onChange={onChange}
      compact={phone}
      toolbar={toolbar}
      preview={
        showPreviews
          ? (index) => decks[index] && <PagePreview deck={decks[index]} index={index} />
          : undefined
      }
    />
  );
}

/** One deck per card that only changes when that card's slide does, so typing redraws one preview. */
function usePreviewDecks(
  settings: ComposeSettings,
  cards: DraftCard[],
  title: string,
): SlideDeck[] {
  const cache = useRef(new Map<string, SlideDeck>());
  return useMemo(() => {
    const composed = composeDeck(
      { ...settings, motion: { ...settings.motion, style: 'none' } },
      cards.map((c) => ({ markdown: c.markdown ?? '', sample: c.sample })),
    );
    const base = toDeck(composed, title);
    const next = new Map<string, SlideDeck>();
    const decks = composed.pages.map((page, i) => {
      const { id: _, ...content } = page;
      const signature = `${settings.theme}|${title}|${i}|${composed.pages.length}|${JSON.stringify(content)}`;
      const deck = cache.current.get(signature) ?? base;
      next.set(signature, deck);
      return deck;
    });
    cache.current = next;
    return decks;
  }, [settings, cards, title]);
}
