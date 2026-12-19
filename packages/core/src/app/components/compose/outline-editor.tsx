import {
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Copy,
  Lock,
  MoreHorizontal,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { autoLayout } from '@/lib/compose/layout';
import { parseSlide, splitOutline } from '@/lib/compose/markdown';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

export type DraftCard = {
  uid: string;
  /** The page this card writes to, once it exists. */
  key?: string;
  /** Null for a page the outline cannot express. */
  markdown: string | null;
  sample?: boolean;
  title?: string;
  layout?: string;
  dirty?: boolean;
};

let uidSeq = 0;
export const draftUid = () => `c${Date.now().toString(36)}${(uidSeq++).toString(36)}`;

export function draftCards(markdown: string[], sampleFrom = Number.POSITIVE_INFINITY): DraftCard[] {
  return markdown.map((md, i) => ({ uid: draftUid(), markdown: md, sample: i >= sampleFrom }));
}

type Layouts = ReturnType<typeof useLocale>['compose']['layouts'];

export function layoutOf(card: DraftCard, index: number): keyof Layouts {
  if (card.markdown === null) {
    return (card.layout && card.layout in LAYOUT_KEYS ? card.layout : 'custom') as keyof Layouts;
  }
  return autoLayout(parseSlide(card.markdown), index);
}

const LAYOUT_KEYS = {
  cover: 1,
  section: 1,
  statement: 1,
  'headline-bullets': 1,
  'big-stat': 1,
  'split-columns': 1,
  'cards-grid': 1,
  timeline: 1,
  quote: 1,
  code: 1,
} as const;

/** Chip, text it inserts, and how much of that text to select so typing replaces the placeholder. */
const INSERTS = [
  ['point', '- ', 0],
  ['number', '42% — ', 3],
  ['quote', '> ', 0],
  ['columns', '## ', 0],
  ['notes', 'Notes: ', 0],
] as const;

type Focus = { uid: string; caret: 'end' | number; select?: number };

/**
 * Card-per-slide Markdown editor. Typing a new `# Title` line, or pasting a
 * whole outline, splits into more cards when the card loses focus.
 */
export function OutlineEditor({
  cards,
  onChange,
  onFocusCard,
  preview,
  compact = false,
  readOnly = false,
  toolbar,
  current,
}: {
  cards: DraftCard[];
  onChange: (next: DraftCard[]) => void;
  onFocusCard?: (index: number) => void;
  preview?: (index: number, card: DraftCard) => ReactNode;
  compact?: boolean;
  readOnly?: boolean;
  toolbar?: ReactNode;
  current?: number;
}) {
  const t = useLocale();
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const [focus, setFocus] = useState<Focus | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const pasted = useRef<string | null>(null);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  useLayoutEffect(() => {
    if (!focus) return;
    const el = refs.current.get(focus.uid);
    if (!el) return;
    el.focus({ preventScroll: false });
    const at = focus.caret === 'end' ? el.value.length : focus.caret;
    el.setSelectionRange(at, at + (focus.select ?? 0));
    el.scrollIntoView({ block: 'nearest' });
    setFocus(null);
  }, [focus]);

  const update = useCallback(
    (uid: string, markdown: string) => {
      onChange(
        cardsRef.current.map((card) =>
          card.uid === uid ? { ...card, markdown, sample: false, dirty: true } : card,
        ),
      );
    },
    [onChange],
  );

  const split = useCallback(
    (uid: string, focusLast: boolean) => {
      const list = cardsRef.current;
      const at = list.findIndex((c) => c.uid === uid);
      const card = list[at];
      if (!card || card.markdown === null) return;
      const parts = splitOutline(card.markdown);
      if (parts.length < 2) return;
      const extra = parts.slice(1).map((markdown) => ({ uid: draftUid(), markdown, dirty: true }));
      onChange([
        ...list.slice(0, at),
        { ...card, markdown: parts[0], sample: false, dirty: true },
        ...extra,
        ...list.slice(at + 1),
      ]);
      if (focusLast) setFocus({ uid: extra[extra.length - 1].uid, caret: 'end' });
    },
    [onChange],
  );

  const insertAfter = useCallback(
    (index: number, markdown = '# ') => {
      const list = cardsRef.current;
      const card: DraftCard = { uid: draftUid(), markdown, dirty: true };
      onChange([...list.slice(0, index + 1), card, ...list.slice(index + 1)]);
      setFocus({ uid: card.uid, caret: 'end' });
    },
    [onChange],
  );

  const move = useCallback(
    (index: number, by: -1 | 1) => {
      const list = [...cardsRef.current];
      const to = index + by;
      if (to < 0 || to >= list.length) return;
      [list[index], list[to]] = [list[to], list[index]];
      onChange(list);
    },
    [onChange],
  );

  const duplicate = useCallback(
    (index: number) => {
      const list = cardsRef.current;
      const source = list[index];
      if (source.markdown === null) return;
      const copy: DraftCard = { uid: draftUid(), markdown: source.markdown, dirty: true };
      onChange([...list.slice(0, index + 1), copy, ...list.slice(index + 1)]);
    },
    [onChange],
  );

  const remove = useCallback(
    (index: number) => {
      const list = cardsRef.current;
      if (list.length <= 1) return;
      onChange(list.filter((_, i) => i !== index));
    },
    [onChange],
  );

  const insertSyntax = (prefix: string, select: number) => {
    const uid = active;
    const el = uid ? refs.current.get(uid) : undefined;
    if (!uid || !el) return;
    const value = el.value;
    const start = el.selectionStart;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEmpty =
      value.slice(lineStart, start).trim() === '' && !value.slice(start).split('\n')[0].trim();
    const insert = lineEmpty ? prefix : `\n${prefix}`;
    const at = lineEmpty
      ? lineStart
      : value.indexOf('\n', start) === -1
        ? value.length
        : value.indexOf('\n', start);
    const next = value.slice(0, at) + insert + value.slice(lineEmpty ? start : at);
    update(uid, next);
    setFocus(
      select
        ? { uid, caret: at + insert.length - prefix.length, select }
        : { uid, caret: at + insert.length },
    );
  };

  return (
    <div className="flex flex-col gap-3" data-outline-editor>
      {toolbar}
      <ol className="flex flex-col">
        {cards.map((card, index) => (
          <li key={card.uid} className="group/row">
            {index > 0 && !readOnly && (
              <AddBetween
                label={t.compose.addSlide}
                onAdd={() => insertAfter(index - 1)}
                compact={compact}
              />
            )}
            <div
              className={cn(
                'grid gap-3',
                preview && !compact
                  ? 'grid-cols-[minmax(0,1fr)_minmax(200px,38%)] items-start'
                  : 'grid-cols-1',
                index === 0 && 'pt-1',
              )}
            >
              <CardBody
                card={card}
                index={index}
                total={cards.length}
                compact={compact}
                readOnly={readOnly}
                active={active === card.uid}
                current={current === index}
                textareaRef={(el) => {
                  if (el) refs.current.set(card.uid, el);
                  else refs.current.delete(card.uid);
                }}
                onInput={(value) => update(card.uid, value)}
                onFocus={() => {
                  setActive(card.uid);
                  onFocusCard?.(index);
                }}
                onBlur={() => {
                  setActive((cur) => (cur === card.uid ? null : cur));
                  split(card.uid, false);
                }}
                onPaste={(e) => {
                  pasted.current = card.uid;
                  const text = e.clipboardData.getData('text/plain');
                  if (!text.includes('\n')) pasted.current = null;
                }}
                onAfterInput={() => {
                  if (pasted.current !== card.uid) return;
                  pasted.current = null;
                  split(card.uid, true);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    insertAfter(index);
                  } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    e.preventDefault();
                    move(index, e.key === 'ArrowUp' ? -1 : 1);
                    setFocus({ uid: card.uid, caret: e.currentTarget.selectionStart });
                  }
                }}
                onMove={(by) => move(index, by)}
                onDuplicate={() => duplicate(index)}
                onRemove={() => remove(index)}
                onSelect={() => onFocusCard?.(index)}
              />
              {preview && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    onFocusCard?.(index);
                    setFocus({ uid: card.uid, caret: 'end' });
                  }}
                  className={cn(
                    'overflow-hidden rounded-[6px] text-left shadow-[0_0_0_1px_var(--color-hairline)] transition-shadow duration-150',
                    active === card.uid && 'shadow-[0_0_0_1.5px_var(--color-brand)]',
                    compact && 'w-full',
                  )}
                  aria-label={format(t.compose.slideLabel, { n: index + 1 })}
                >
                  {preview(index, card)}
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {!readOnly && (
        <button
          type="button"
          onClick={() => insertAfter(cards.length - 1)}
          className="flex h-11 items-center justify-center gap-1.5 rounded-[8px] border border-dashed border-foreground/20 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:border-foreground/35 hover:text-foreground active:bg-foreground/[0.04]"
        >
          <Plus className="size-3.5" />
          {t.compose.addSlide}
        </button>
      )}
      {compact && !readOnly && active && (
        <InsertBar
          onSlide={() => {
            const index = cards.findIndex((c) => c.uid === active);
            insertAfter(index);
          }}
          onInsert={insertSyntax}
        />
      )}
    </div>
  );
}

function AddBetween({
  label,
  onAdd,
  compact,
}: {
  label: string;
  onAdd: () => void;
  compact: boolean;
}) {
  return (
    <div className={cn('relative flex items-center justify-center', compact ? 'h-5' : 'h-4')}>
      <button
        type="button"
        onClick={onAdd}
        aria-label={label}
        title={label}
        className={cn(
          'relative z-10 flex size-5 items-center justify-center rounded-full bg-background text-muted-foreground shadow-[0_0_0_1px_var(--color-hairline)] transition-opacity duration-150 hover:text-foreground',
          !compact &&
            'opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-100',
        )}
      >
        <Plus className="size-3" />
      </button>
    </div>
  );
}

function CardBody({
  card,
  index,
  total,
  compact,
  readOnly,
  active,
  current,
  textareaRef,
  onInput,
  onAfterInput,
  onFocus,
  onBlur,
  onPaste,
  onKeyDown,
  onMove,
  onDuplicate,
  onRemove,
  onSelect,
}: {
  card: DraftCard;
  index: number;
  total: number;
  compact: boolean;
  readOnly: boolean;
  active: boolean;
  current: boolean;
  textareaRef: (el: HTMLTextAreaElement | null) => void;
  onInput: (value: string) => void;
  onAfterInput: () => void;
  onFocus: () => void;
  onBlur: () => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onMove: (by: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onSelect: () => void;
}) {
  const t = useLocale();
  const layout = layoutOf(card, index);
  const local = useRef<HTMLTextAreaElement | null>(null);
  const afterInput = useRef(onAfterInput);
  afterInput.current = onAfterInput;

  // biome-ignore lint/correctness/useExhaustiveDependencies: grows with the text it shows
  useLayoutEffect(() => {
    const el = local.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [card.markdown, compact]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per text change, after the new text is on screen
  useEffect(() => {
    afterInput.current();
  }, [card.markdown]);

  const locked = card.markdown === null;

  return (
    <div
      data-outline-card={index}
      className={cn(
        'flex min-w-0 flex-col rounded-[8px] bg-background shadow-[0_0_0_1px_var(--color-hairline)] transition-shadow duration-150',
        active && 'shadow-[0_0_0_1.5px_var(--color-brand)]',
        current &&
          !active &&
          'shadow-[0_0_0_1px_var(--color-hairline),inset_3px_0_0_var(--color-brand)]',
      )}
      data-current={current ? '' : undefined}
    >
      <div className="flex h-8 items-center gap-2 pr-1 pl-3">
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span
          className="rounded-[4px] bg-foreground/[0.06] px-1.5 py-px text-[11px] font-medium text-foreground/80"
          data-outline-layout={layout}
        >
          {t.compose.layouts[layout]}
        </span>
        {card.sample && (
          <span className="truncate text-[11px] text-muted-foreground">{t.compose.sampleChip}</span>
        )}
        <span className="flex-1" />
        {!readOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t.compose.slideActions}
              className="flex size-7 items-center justify-center rounded-[5px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <MoreHorizontal className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[168px]">
              <DropdownMenuItem disabled={index === 0} onClick={() => onMove(-1)}>
                <ChevronUp />
                {t.compose.moveUp}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === total - 1} onClick={() => onMove(1)}>
                <ChevronDown />
                {t.compose.moveDown}
              </DropdownMenuItem>
              {!locked && (
                <DropdownMenuItem onClick={onDuplicate}>
                  <Copy />
                  {t.compose.duplicate}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={total <= 1} onClick={onRemove}>
                <Trash2 />
                {t.compose.remove}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {locked ? (
        <button
          type="button"
          onClick={onSelect}
          className="flex items-start gap-2.5 px-3 pt-0.5 pb-3 text-left"
        >
          <Lock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium">
              {card.title || t.compose.locked}
            </span>
            <span className="block text-[12px] text-muted-foreground">{t.compose.lockedHint}</span>
          </span>
        </button>
      ) : (
        <textarea
          ref={(el) => {
            local.current = el;
            textareaRef(el);
          }}
          value={card.markdown ?? ''}
          readOnly={readOnly}
          spellCheck
          rows={2}
          aria-label={format(t.compose.slideLabel, { n: index + 1 })}
          onChange={(e) => onInput(e.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          className={cn(
            'block w-full resize-none overflow-hidden bg-transparent px-3 pt-0.5 pb-3 font-mono leading-[1.6] text-foreground outline-none placeholder:text-muted-foreground',
            compact ? 'text-[16px]' : 'text-[13.5px]',
            card.sample && 'text-foreground/60 focus:text-foreground',
          )}
        />
      )}
    </div>
  );
}

function InsertBar({
  onSlide,
  onInsert,
}: {
  onSlide: () => void;
  onInsert: (prefix: string, select: number) => void;
}) {
  const t = useLocale();
  const bottom = useKeyboardInset();
  return (
    <div
      className="fixed inset-x-0 z-[60] flex gap-1.5 overflow-x-auto border-t border-hairline bg-material px-3 py-2 backdrop-blur-xl [scrollbar-width:none]"
      style={{ bottom }}
      onPointerDown={(e) => e.preventDefault()}
      data-outline-insert-bar
    >
      <Chip onPress={onSlide}>{t.compose.chips.slide}</Chip>
      {INSERTS.map(([id, prefix, select]) => (
        <Chip key={id} onPress={() => onInsert(prefix, select)}>
          {t.compose.chips[id]}
        </Chip>
      ))}
    </div>
  );
}

function Chip({ children, onPress }: { children: ReactNode; onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="h-8 shrink-0 rounded-full bg-foreground/[0.07] px-3 text-[13px] font-medium text-foreground select-none [touch-action:manipulation] active:bg-foreground/[0.14]"
    >
      {children}
    </button>
  );
}

function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () =>
      setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    measure();
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    };
  }, []);
  return inset;
}

export function SyntaxHelp() {
  const t = useLocale();
  const lines = t.compose.syntax;
  return (
    <Popover>
      <PopoverTrigger className="inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground">
        <CircleHelp className="size-3.5" />
        {t.compose.syntaxHelp}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[300px] p-3">
        <ul className="flex flex-col gap-1.5 font-mono text-[12px] leading-snug">
          {(
            [
              'title',
              'point',
              'cards',
              'stat',
              'steps',
              'columns',
              'quote',
              'notes',
              'hint',
            ] as const
          ).map((key) => (
            <li key={key} className="text-foreground/85">
              {lines[key]}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
