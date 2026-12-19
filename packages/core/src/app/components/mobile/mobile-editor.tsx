import {
  ChevronLeft,
  Circle,
  Copy,
  FilePlus2,
  ImageIcon,
  Images,
  Minus,
  MoreHorizontal,
  ListTree,
  NotebookPen,
  Palette,
  Play,
  Plus,
  Redo2,
  Square,
  SquareRoundCorner,
  Type,
  Undo2,
  WandSparkles,
  X,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useHistory } from '@/components/history-provider';
import { AssetPickerDialog } from '@/components/inspector/asset-picker-dialog';
import { InspectorPanel } from '@/components/inspector/inspector-panel';
import { useInspector } from '@/components/inspector/inspector-provider';
import type { PageInfo } from '@/components/inspector/page-panel';
import { useDesignPanelState } from '@/components/style-panel/design-provider';
import { DesignPanel } from '@/components/style-panel/style-panel';
import type { ThumbnailActions } from '@/components/thumbnail-rail';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { DesignSystem } from '@/lib/design';
import type { ShapeKind } from '@/lib/inspector/element-templates';
import { useNotes } from '@/lib/inspector/use-notes';
import type { Page } from '@/lib/sdk';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { KeyboardBar, QuickFormatBar } from './mobile-format';
import { MobilePageStrip } from './mobile-page-strip';
import { MobileSheet } from './mobile-sheet';

export type MobileTab = 'insert' | 'format' | 'design' | 'motion' | 'outline' | 'notes';
type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'failed';

const AUTOSAVE_DELAY_MS = 1200;

// Edits on the canvas are buffered until saved. A phone has no Save shortcut
// and apps can be swiped away at any moment, so the buffer is written once
// the user pauses, and straight away when the tab is hidden.
function useMobileAutosave(): { status: SaveStatus; retry: () => void } {
  const { pendingCount, committing, commitEdits, inlineEdit } = useInspector();
  const design = useDesignPanelState();
  const [status, setStatus] = useState<SaveStatus>('idle');
  const dirty = pendingCount > 0 || design.dirty;
  const busy = committing || design.committing;
  const latest = useRef({ commitEdits, design, pendingCount });
  latest.current = { commitEdits, design, pendingCount };

  const save = useCallback(async () => {
    const { commitEdits: commit, design: current, pendingCount: count } = latest.current;
    const tasks: Promise<unknown>[] = [];
    if (count > 0) tasks.push(Promise.resolve(commit()));
    if (current.dirty) tasks.push(Promise.resolve(current.commit()));
    if (!tasks.length) return;
    setStatus('saving');
    const results = await Promise.allSettled(tasks);
    setStatus(results.some((result) => result.status === 'rejected') ? 'failed' : 'saved');
  }, []);

  useEffect(() => {
    if (busy) {
      setStatus('saving');
      return;
    }
    if (!dirty) {
      setStatus((previous) =>
        previous === 'saving' || previous === 'pending' ? 'saved' : previous,
      );
      return;
    }
    setStatus((previous) => (previous === 'failed' ? previous : 'pending'));
    // Saving mid-sentence would re-render the slide under the caret.
    if (inlineEdit) return;
    const timer = window.setTimeout(() => void save(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, busy, inlineEdit, save]);

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') void save();
    };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [save]);

  return { status, retry: () => void save() };
}

// The editor paints under the notch and home indicator and pads its own bars
// with the safe-area insets, which are only reported under viewport-fit=cover.
export function useViewportFitCover(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return;
    const previous = meta.content;
    if (/viewport-fit=cover/.test(previous)) return;
    meta.content = `${previous}, viewport-fit=cover`;
    return () => {
      meta.content = previous;
    };
  }, [enabled]);
}

export function MobileTopBar({
  title,
  index,
  total,
  onBack,
  onPresent,
  menu,
}: {
  title: ReactNode;
  index: number;
  total: number;
  onBack?: () => void;
  onPresent: () => void;
  menu: ReactNode;
}) {
  const t = useLocale();
  const history = useHistory();
  const { committing } = useInspector();
  const { status, retry } = useMobileAutosave();
  // A step asked for while a save is in flight runs once it lands.
  const queued = useRef<'undo' | 'redo' | null>(null);
  useEffect(() => {
    if (committing || !queued.current) return;
    const step = queued.current;
    queued.current = null;
    if (step === 'redo') history.redo();
    else history.undo();
  }, [committing, history]);
  const step = (direction: 'undo' | 'redo') => {
    if (committing) queued.current = direction;
    else if (direction === 'redo') history.redo();
    else history.undo();
  };

  const statusLabel =
    status === 'saving'
      ? t.mobile.saving
      : status === 'pending'
        ? t.mobile.pending
        : status === 'failed'
          ? t.mobile.saveFailed
          : status === 'saved'
            ? t.mobile.saved
            : null;

  return (
    <header
      data-mobile-top-bar
      className="flex shrink-0 items-center gap-0.5 bg-sidebar px-1"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingLeft: 'max(4px, env(safe-area-inset-left))',
        paddingRight: 'max(4px, env(safe-area-inset-right))',
      }}
    >
      {onBack && (
        <IconButton label={t.slide.backToHome} onClick={onBack}>
          <ChevronLeft className="size-[22px]" />
        </IconButton>
      )}
      <div className="flex min-w-0 flex-1 flex-col justify-center py-1 pl-1">
        <div className="min-w-0 text-[15px] [&_button]:max-w-full">{title}</div>
        <div className="flex min-w-0 items-center gap-1.5 px-1 text-[11.5px] leading-4 text-muted-foreground">
          <span className="shrink-0 font-mono tabular-nums">
            {format(t.mobile.pageOf, { n: index + 1, total })}
          </span>
          {statusLabel && (
            <>
              <span aria-hidden>·</span>
              {status === 'failed' ? (
                <button
                  type="button"
                  onClick={retry}
                  className="truncate font-medium text-destructive underline-offset-2 active:underline"
                >
                  {statusLabel}
                </button>
              ) : (
                <span role="status" className="flex min-w-0 items-center gap-1 truncate">
                  <span
                    aria-hidden
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      status === 'saved' ? 'bg-emerald-500' : 'bg-amber-500',
                      status === 'saving' && 'motion-safe:animate-pulse',
                    )}
                  />
                  {statusLabel}
                </span>
              )}
            </>
          )}
        </div>
      </div>
      <IconButton label={t.mobile.undo} disabled={!history.canUndo} onClick={() => step('undo')}>
        <Undo2 className="size-5" />
      </IconButton>
      <IconButton label={t.mobile.redo} disabled={!history.canRedo} onClick={() => step('redo')}>
        <Redo2 className="size-5" />
      </IconButton>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t.slide.moreActions}
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-foreground/85 transition-[background-color,scale] duration-100 active:scale-95 active:bg-muted"
        >
          <MoreHorizontal className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[220px] [&_[role=menuitem]]:min-h-10">
          {menu}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        onClick={onPresent}
        aria-label={t.slide.present}
        className="mr-1 ml-1 flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-brand px-3.5 text-[14px] font-semibold text-brand-foreground shadow-sm transition-[scale,opacity] duration-100 active:scale-95 active:opacity-90"
      >
        <Play className="size-3.5 fill-current" />
      </button>
    </header>
  );
}

export function MobileDock({
  slideId,
  pages,
  design,
  index,
  total,
  page,
  notesInitial,
  structural,
  actions,
  onSelectPage,
  onReorder,
  onOverview,
  motion,
  outline,
}: {
  slideId: string;
  pages: Page[];
  design?: DesignSystem;
  index: number;
  total: number;
  page: PageInfo;
  notesInitial?: string;
  structural: boolean;
  actions?: ThumbnailActions;
  onSelectPage: (index: number) => void;
  onReorder?: (from: number, to: number) => void;
  onOverview: () => void;
  motion: (onClose: () => void) => ReactNode;
  outline?: (onClose: () => void) => ReactNode;
}) {
  const t = useLocale();
  const { selected, inlineEdit } = useInspector();
  const [tab, setTab] = useState<MobileTab | null>(null);
  const [constrain, setConstrain] = useState(false);
  const close = useCallback(() => setTab(null), []);
  const toggle = (next: MobileTab) => setTab((current) => (current === next ? null : next));

  const tabs: { id: MobileTab; label: string; icon: typeof Plus }[] = [
    { id: 'insert', label: t.mobile.tabInsert, icon: Plus },
    { id: 'format', label: t.mobile.tabFormat, icon: Type },
    { id: 'design', label: t.mobile.tabDesign, icon: Palette },
    { id: 'motion', label: t.mobile.tabMotion, icon: WandSparkles },
    ...(outline ? [{ id: 'outline' as const, label: t.compose.outlineTitle, icon: ListTree }] : []),
    { id: 'notes', label: t.mobile.tabNotes, icon: NotebookPen },
  ];
  const sheetLabel = tabs.find((entry) => entry.id === tab)?.label ?? '';

  return (
    <>
      <MobileSheet open={tab !== null} label={sheetLabel} onClose={close}>
        <div className="h-full [&_input]:text-[16px] [&_select]:text-[16px] [&_textarea]:text-[16px]">
          {tab === 'format' && (
            <InspectorPanel
              page={page}
              constrain={constrain}
              onConstrainChange={setConstrain}
              onClose={close}
            />
          )}
          {tab === 'design' && <DesignPanel onClose={close} />}
          {tab === 'motion' && motion(close)}
          {tab === 'outline' && outline?.(close)}
          {tab === 'insert' && (
            <InsertPanel
              slideId={slideId}
              index={index}
              structural={structural}
              actions={actions}
              onDone={close}
            />
          )}
          {tab === 'notes' && (
            <NotesPanel
              slideId={slideId}
              index={index}
              total={total}
              initial={notesInitial}
              onClose={close}
            />
          )}
        </div>
      </MobileSheet>
      {tab === null &&
        !inlineEdit &&
        (selected ? (
          <QuickFormatBar onOpenFormat={() => setTab('format')} />
        ) : (
          <MobilePageStrip
            pages={pages}
            design={design}
            current={index}
            onSelect={onSelectPage}
            actions={actions}
            onReorder={onReorder}
            onOverview={onOverview}
          />
        ))}
      <nav
        aria-label={t.mobile.tabFormat}
        data-mobile-tab-bar
        className="flex shrink-0 items-stretch border-t border-hairline bg-sidebar"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {tabs.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(id)}
              className={cn(
                'relative flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-[3px] text-[10.5px] font-medium tracking-[0.01em] transition-colors duration-150 active:bg-muted/60',
                active ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <Icon className="size-[21px]" strokeWidth={active ? 2.1 : 1.75} />
              <span className="max-w-full truncate px-0.5">{label}</span>
              {id === 'format' && selected && !active && (
                <span
                  aria-hidden
                  className="absolute top-2 right-[calc(50%-17px)] size-1.5 rounded-full bg-brand"
                />
              )}
              {active && (
                <span
                  aria-hidden
                  className="absolute top-0 left-1/2 h-[2px] w-7 -translate-x-1/2 rounded-full bg-foreground"
                />
              )}
            </button>
          );
        })}
      </nav>
      {inlineEdit && <KeyboardBar />}
    </>
  );
}

function InsertPanel({
  slideId,
  index,
  structural,
  actions,
  onDone,
}: {
  slideId: string;
  index: number;
  structural: boolean;
  actions?: ThumbnailActions;
  onDone: () => void;
}) {
  const t = useLocale();
  const { structure, committing } = useInspector();
  const [picking, setPicking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const run = (task: () => unknown) => {
    onDone();
    void task();
  };
  const shapes: { kind: ShapeKind; label: string; icon: typeof Square }[] = [
    { kind: 'rect', label: t.inspector.shapeRectangle, icon: Square },
    { kind: 'rounded', label: t.inspector.shapeRounded, icon: SquareRoundCorner },
    { kind: 'ellipse', label: t.inspector.shapeEllipse, icon: Circle },
    { kind: 'line', label: t.inspector.shapeLine, icon: Minus },
  ];

  return (
    <SheetPanel title={t.mobile.tabInsert} onClose={onDone}>
      {structural ? (
        <SheetSection title={t.mobile.elementSection}>
          <div className="grid grid-cols-3 gap-2">
            <InsertTile
              label={t.inspector.elementText}
              icon={<Type className="size-6" />}
              disabled={committing}
              onClick={() => run(() => structure.insertText())}
            />
            <InsertTile
              label={t.mobile.photo}
              icon={<ImageIcon className="size-6" />}
              disabled={committing}
              onClick={() => fileRef.current?.click()}
            />
            <InsertTile
              label={t.mobile.library}
              icon={<Images className="size-6" />}
              disabled={committing}
              onClick={() => setPicking(true)}
            />
            {shapes.map(({ kind, label, icon: Icon }) => (
              <InsertTile
                key={kind}
                label={label}
                icon={<Icon className="size-6" />}
                disabled={committing}
                onClick={() => run(() => structure.insertShape(kind))}
              />
            ))}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = '';
              if (files.length) run(() => structure.insertImageFiles(files));
            }}
          />
        </SheetSection>
      ) : (
        <p className="mx-4 mt-3 rounded-[10px] bg-muted/60 px-3.5 py-3 text-[13px] leading-relaxed text-muted-foreground">
          {t.mobile.fixedLayout}
        </p>
      )}
      {actions && (
        <SheetSection title={t.mobile.pageSection}>
          <div className="grid grid-cols-2 gap-2">
            <InsertTile
              label={t.thumbnailRail.addPage}
              icon={<FilePlus2 className="size-6" />}
              onClick={() => run(() => actions.onAdd(index))}
              row
            />
            <InsertTile
              label={t.thumbnailRail.duplicatePage}
              icon={<Copy className="size-6" />}
              onClick={() => run(() => actions.onDuplicate(index))}
              row
            />
          </div>
        </SheetSection>
      )}
      {picking && (
        <AssetPickerDialog
          slideId={slideId}
          onClose={() => setPicking(false)}
          onPick={(asset, scope) => {
            setPicking(false);
            run(() => structure.insertImage(asset, scope));
          }}
        />
      )}
    </SheetPanel>
  );
}

function NotesPanel({
  slideId,
  index,
  total,
  initial,
  onClose,
}: {
  slideId: string;
  index: number;
  total: number;
  initial?: string;
  onClose: () => void;
}) {
  const t = useLocale();
  const { value, setValue, status, flush } = useNotes(slideId, index, initial);
  const statusLabel =
    status.kind === 'saving'
      ? t.notesDrawer.statusSaving
      : status.kind === 'saved'
        ? t.notesDrawer.statusSaved
        : status.kind === 'error'
          ? format(t.notesDrawer.statusError, { msg: status.message })
          : '';

  return (
    <SheetPanel
      title={t.mobile.notesTitle}
      meta={format(t.notesDrawer.pageLabel, { n: index + 1, total })}
      onClose={() => {
        void flush();
        onClose();
      }}
    >
      <div className="flex h-full flex-col px-4 pb-4">
        <textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => void flush()}
          placeholder={t.notesDrawer.placeholder}
          aria-label={t.mobile.notesTitle}
          enterKeyHint="done"
          className="min-h-0 w-full flex-1 resize-none rounded-[12px] border border-hairline bg-background px-3.5 py-3 leading-relaxed outline-none placeholder:text-muted-foreground/70 focus:border-foreground/25"
        />
        <p aria-live="polite" className="mt-2 h-4 text-[12px] text-muted-foreground">
          {statusLabel}
        </p>
      </div>
    </SheetPanel>
  );
}

function SheetPanel({
  title,
  meta,
  onClose,
  children,
}: {
  title: string;
  meta?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useLocale();
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 px-4">
        <h2 className="font-heading text-[15px] font-semibold tracking-tight">{title}</h2>
        {meta && <span className="font-mono text-[11px] text-muted-foreground">{meta}</span>}
        <button
          type="button"
          onClick={onClose}
          aria-label={t.mobile.close}
          className="-mr-2 ml-auto flex size-9 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
        >
          <X className="size-[18px]" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        {children}
      </div>
    </div>
  );
}

function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-4 pt-2 pb-4">
      <h3 className="eyebrow mb-2.5">{title}</h3>
      {children}
    </section>
  );
}

function InsertTile({
  label,
  icon,
  onClick,
  disabled = false,
  row = false,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  row?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex items-center rounded-[14px] bg-background text-foreground/90 shadow-[0_0_0_1px_var(--hairline)] transition-[scale,background-color] duration-100 active:scale-[0.97] active:bg-muted disabled:opacity-40',
        row
          ? 'h-14 gap-3 px-4 text-left text-[14px] font-medium'
          : 'aspect-[1.15] flex-col justify-center gap-2 text-[12.5px] font-medium',
      )}
    >
      <span className="text-foreground/75">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function IconButton({
  label,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-foreground/85 transition-[background-color,scale,opacity] duration-100 active:scale-95 active:bg-muted disabled:opacity-30"
    >
      {children}
    </button>
  );
}
